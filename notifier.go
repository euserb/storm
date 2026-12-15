package storm

import (
	"context"
	"encoding/json"
	"net/http"
	"sort"
	"sync"
	"time"

	deluge "github.com/gdm85/go-libdeluge"
	"github.com/relvacode/storm/webpush"
	"go.uber.org/zap"
)

// Observation is the part of a torrent's state the Notifier needs.
type Observation struct {
	Hash        string
	Name        string
	Finished    bool
	Downloading bool
}

// EventKind is the kind of change the Tracker detected.
type EventKind int

const (
	EventStarted EventKind = iota
	EventFinished
)

// Event is a change that may be notified. ActiveCount is the number of downloading torrents
// in the observation that produced the event.
type Event struct {
	Kind        EventKind
	Hash        string
	Name        string
	ActiveCount int
}

// Tracker turns successive observations of all torrents into Started and Finished events.
// It does no I/O. Torrents seen in the first observation produce no events, a finished torrent
// produces at most one Finished event while it stays in Deluge, and removing then re-adding
// a torrent makes it new again.
type Tracker struct {
	initialized bool
	// present maps each known hash to whether it has been seen finished
	present map[string]bool
}

// Observe records a complete observation and returns the events it produced, ordered by hash.
func (t *Tracker) Observe(obs []Observation) []Event {
	active := 0
	for _, o := range obs {
		if o.Downloading {
			active++
		}
	}

	if !t.initialized {
		t.present = make(map[string]bool, len(obs))
		for _, o := range obs {
			t.present[o.Hash] = t.present[o.Hash] || o.Finished
		}
		t.initialized = true
		return nil
	}

	seen := make(map[string]bool, len(obs))
	var events []Event
	for _, o := range obs {
		if seen[o.Hash] {
			continue
		}
		seen[o.Hash] = true

		finished, known := t.present[o.Hash]
		switch {
		case !known:
			events = append(events, Event{Kind: EventStarted, Hash: o.Hash, Name: o.Name, ActiveCount: active})
			t.present[o.Hash] = o.Finished
		case !finished && o.Finished:
			events = append(events, Event{Kind: EventFinished, Hash: o.Hash, Name: o.Name, ActiveCount: active})
			t.present[o.Hash] = true
		}
	}

	for hash := range t.present {
		if !seen[hash] {
			delete(t.present, hash)
		}
	}

	sort.SliceStable(events, func(i, j int) bool { return events[i].Hash < events[j].Hash })
	return events
}

// PushPayload is the JSON message the service worker shows as a notification.
// It never contains a download folder, tracker or API key.
type PushPayload struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Badge int    `json:"badge"`
	Tag   string `json:"tag"`
}

// PushSender delivers one encrypted message to a subscription and returns the push service status code.
type PushSender interface {
	Send(ctx context.Context, sub webpush.Subscription, msg webpush.Message) (int, error)
}

// VAPIDSender sends push messages signed with VAPID keys.
type VAPIDSender struct {
	Client  *http.Client
	Keys    webpush.VAPIDKeys
	Subject string
}

func (s *VAPIDSender) Send(ctx context.Context, sub webpush.Subscription, msg webpush.Message) (int, error) {
	return webpush.Send(ctx, s.Client, sub, s.Keys, s.Subject, msg)
}

// PushService holds what the API and the Notifier need to send push messages.
type PushService struct {
	Store     *SubscriptionStore
	Sender    PushSender
	PublicKey string
	// BasePath is the Storm base path, always ending in "/"
	BasePath string
	Log      *zap.Logger
	// RetryDelays are the waits before each retry of a transient failure
	RetryDelays []time.Duration
}

// DeliveryResult is the outcome of one delivery.
type DeliveryResult struct {
	Status int
	Err    error
	Gone   bool
}

// Ok reports whether the push service accepted the message.
func (r DeliveryResult) Ok() bool {
	return r.Err == nil && r.Status >= 200 && r.Status < 300
}

func isTransient(status int, err error) bool {
	return err != nil || status == http.StatusTooManyRequests || status >= 500
}

// Deliver sends a payload to one subscription, retrying transient failures and
// deleting the subscription when the push service reports it gone.
func (p *PushService) Deliver(ctx context.Context, sub StoredSubscription, payload PushPayload) DeliveryResult {
	data, err := json.Marshal(&payload)
	if err != nil {
		return DeliveryResult{Err: err}
	}
	msg := webpush.Message{TTL: 24 * 60 * 60, Urgency: "normal", Payload: data}

	var result DeliveryResult
	for attempt := 0; ; attempt++ {
		status, err := p.Sender.Send(ctx, sub.Subscription, msg)
		result = DeliveryResult{Status: status, Err: err}

		if result.Ok() {
			return result
		}
		if status == http.StatusNotFound || status == http.StatusGone {
			result.Gone = true
			if _, delErr := p.Store.Delete(sub.Endpoint); delErr != nil {
				p.Log.Warn("Failed to delete expired push subscription", zap.Error(delErr))
			} else {
				p.Log.Info("Removed expired push subscription", zap.Int("status", status))
			}
			return result
		}
		if !isTransient(status, err) || attempt >= len(p.RetryDelays) {
			p.Log.Warn("Dropped push message", zap.Int("status", status), zap.Error(err), zap.Int("attempts", attempt+1))
			return result
		}

		select {
		case <-ctx.Done():
			return DeliveryResult{Err: ctx.Err()}
		case <-time.After(p.RetryDelays[attempt]):
		}
	}
}

// PayloadFor builds the notification for an event. It is called once per event,
// so every retry of every delivery carries the same badge value.
func (p *PushService) PayloadFor(e Event) PushPayload {
	payload := PushPayload{Body: e.Name, URL: p.BasePath, Badge: e.ActiveCount}
	switch e.Kind {
	case EventStarted:
		payload.Title = "Download started"
		payload.Tag = e.Hash + ":started"
	default:
		payload.Title = "Download finished"
		payload.Tag = e.Hash + ":finished"
	}
	return payload
}

// Notifier polls Deluge and sends push messages for started and finished downloads.
type Notifier struct {
	Push     *PushService
	Pool     *ConnectionPool
	Interval time.Duration
	Log      *zap.Logger

	tracker Tracker
	wg      sync.WaitGroup
}

// Dispatch sends the events to every matching subscription in the background.
// Started events only go to subscriptions with NotifyOnStart.
func (n *Notifier) Dispatch(ctx context.Context, events []Event) {
	if len(events) == 0 {
		return
	}
	subs := n.Push.Store.All()
	for _, e := range events {
		payload := n.Push.PayloadFor(e)
		for _, sub := range subs {
			if e.Kind == EventStarted && !sub.NotifyOnStart {
				continue
			}
			n.wg.Add(1)
			go func(sub StoredSubscription) {
				defer n.wg.Done()
				n.Push.Deliver(ctx, sub, payload)
			}(sub)
		}
	}
}

// Wait blocks until all background deliveries have finished.
func (n *Notifier) Wait() {
	n.wg.Wait()
}

// ObservationsFrom converts Deluge torrent statuses to observations.
func ObservationsFrom(torrents map[string]*deluge.TorrentStatus) []Observation {
	obs := make([]Observation, 0, len(torrents))
	for hash, t := range torrents {
		if t == nil {
			continue
		}
		obs = append(obs, Observation{
			Hash:        hash,
			Name:        t.Name,
			Finished:    t.IsFinished,
			Downloading: t.State == string(deluge.StateDownloading),
		})
	}
	return obs
}

// CountDownloading returns the number of torrents in the Downloading state.
func CountDownloading(torrents map[string]*deluge.TorrentStatus) int {
	n := 0
	for _, t := range torrents {
		if t != nil && t.State == string(deluge.StateDownloading) {
			n++
		}
	}
	return n
}

func (n *Notifier) poll(ctx context.Context) {
	pollCtx, cancel := context.WithTimeout(ctx, n.Interval)
	defer cancel()

	conn, err := n.Pool.Get(pollCtx)
	if err != nil {
		n.Log.Debug("Notifier could not reach Deluge; skipping this poll", zap.Error(err))
		return
	}
	torrents, err := conn.TorrentsStatus(deluge.StateUnspecified, nil)
	n.Pool.Put(conn)
	if err != nil {
		n.Log.Debug("Notifier could not read torrents; skipping this poll", zap.Error(err))
		return
	}

	n.Dispatch(ctx, n.tracker.Observe(ObservationsFrom(torrents)))
}

// Run polls until ctx is cancelled, then waits for running deliveries.
func (n *Notifier) Run(ctx context.Context) {
	ticker := time.NewTicker(n.Interval)
	defer ticker.Stop()

	n.poll(ctx)
	for {
		select {
		case <-ctx.Done():
			n.Wait()
			return
		case <-ticker.C:
			n.poll(ctx)
		}
	}
}
