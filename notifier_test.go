package storm

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/relvacode/storm/webpush"
	"go.uber.org/zap"
)

func randomObservations(r *rand.Rand, steps int) [][]Observation {
	type torrent struct {
		finished    bool
		downloading bool
	}
	state := map[string]*torrent{}
	next := 0
	var seq [][]Observation
	for i := 0; i < steps; i++ {
		switch r.Intn(6) {
		case 0: // add
			h := fmt.Sprintf("h%02d", next%15)
			next++
			if _, ok := state[h]; !ok {
				state[h] = &torrent{finished: r.Intn(4) == 0, downloading: true}
			}
		case 1: // remove
			for h := range state {
				delete(state, h)
				break
			}
		case 2: // finish
			for _, t := range state {
				if !t.finished {
					t.finished, t.downloading = true, false
					break
				}
			}
		case 3: // recheck: finished torrent temporarily not finished
			for _, t := range state {
				if t.finished {
					t.finished = false
					break
				}
			}
		}
		var obs []Observation
		for h, t := range state {
			obs = append(obs, Observation{Hash: h, Name: "name-" + h, Finished: t.finished, Downloading: t.downloading})
		}
		seq = append(seq, obs)
		if r.Intn(4) == 0 { // replay the same observation
			seq = append(seq, obs)
		}
	}
	return seq
}

func TestTrackerProperties(t *testing.T) {
	r := rand.New(rand.NewSource(42))
	for run := 0; run < 300; run++ {
		seq := randomObservations(r, 40)
		var tracker Tracker
		started := map[string]int{}
		finished := map[string]int{}
		initial := map[string]bool{}
		firstSeenFinished := map[string]bool{}
		known := map[string]bool{}

		for i, obs := range seq {
			events := tracker.Observe(obs)
			current := map[string]bool{}
			for _, o := range obs {
				current[o.Hash] = true
			}

			if i == 0 {
				if len(events) != 0 {
					t.Fatalf("run %d: first observation produced events", run)
				}
				for _, o := range obs {
					initial[o.Hash] = true
					known[o.Hash] = true
					if o.Finished {
						firstSeenFinished[o.Hash] = true
					}
				}
				continue
			}

			// Removed torrents become new again
			for h := range known {
				if !current[h] {
					delete(known, h)
					delete(initial, h)
					delete(firstSeenFinished, h)
					started[h], finished[h] = 0, 0
				}
			}

			for _, e := range events {
				switch e.Kind {
				case EventStarted:
					started[e.Hash]++
					if initial[e.Hash] {
						t.Fatalf("run %d: started event for a torrent in the first observation", run)
					}
				case EventFinished:
					finished[e.Hash]++
					if firstSeenFinished[e.Hash] {
						t.Fatalf("run %d: finished event for a torrent first seen finished", run)
					}
				}
			}
			for _, o := range obs {
				if !known[o.Hash] {
					known[o.Hash] = true
					if o.Finished {
						firstSeenFinished[o.Hash] = true
					}
				}
				if started[o.Hash] > 1 || finished[o.Hash] > 1 {
					t.Fatalf("run %d: duplicate events for %s", run, o.Hash)
				}
				if !initial[o.Hash] && started[o.Hash] != 1 {
					t.Fatalf("run %d: new torrent %s has %d started events", run, o.Hash, started[o.Hash])
				}
			}

			// Replaying produces nothing new
			if again := (tracker).Observe(obs); len(again) != 0 {
				t.Fatalf("run %d: replay produced %d events", run, len(again))
			}
		}
	}
}

func TestTrackerActiveCount(t *testing.T) {
	var tr Tracker
	tr.Observe(nil)
	events := tr.Observe([]Observation{
		{Hash: "a", Name: "A", Downloading: true},
		{Hash: "b", Name: "B", Downloading: true},
		{Hash: "c", Name: "C", Finished: true},
	})
	if len(events) != 3 {
		t.Fatalf("want 3 started events, got %d", len(events))
	}
	for _, e := range events {
		if e.Kind != EventStarted || e.ActiveCount != 2 {
			t.Fatalf("unexpected event %+v", e)
		}
	}
	// c was first seen finished: no finished event, ever
	if ev := tr.Observe([]Observation{{Hash: "c", Finished: true}}); len(ev) != 0 {
		t.Fatalf("unexpected events %+v", ev)
	}
}

type fakeSender struct {
	mu       sync.Mutex
	statuses []int // returned in order, then 201
	sent     []string
}

func (f *fakeSender) Send(_ context.Context, sub webpush.Subscription, msg webpush.Message) (int, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, sub.Endpoint+" "+string(msg.Payload))
	if len(f.statuses) > 0 {
		s := f.statuses[0]
		f.statuses = f.statuses[1:]
		return s, nil
	}
	return 201, nil
}

func newTestPush(t *testing.T, sender PushSender) *PushService {
	store, err := OpenSubscriptionStore(t.TempDir(), zap.NewNop())
	if err != nil {
		t.Fatal(err)
	}
	return &PushService{Store: store, Sender: sender, BasePath: "/", Log: zap.NewNop(), RetryDelays: []time.Duration{0, 0, 0}}
}

func TestDispatchFanOut(t *testing.T) {
	sender := &fakeSender{}
	push := newTestPush(t, sender)
	for i, on := range []bool{true, false, true} {
		var sub webpush.Subscription
		sub.Endpoint = fmt.Sprintf("https://push.example.com/%d", i)
		if err := push.Store.Put(StoredSubscription{Subscription: sub, NotifyOnStart: on}); err != nil {
			t.Fatal(err)
		}
	}

	n := &Notifier{Push: push, Log: zap.NewNop()}
	n.Dispatch(context.Background(), []Event{
		{Kind: EventStarted, Hash: "a", Name: "A", ActiveCount: 1},
		{Kind: EventFinished, Hash: "b", Name: "B", ActiveCount: 1},
	})
	n.Wait()

	sort.Strings(sender.sent)
	started, finishedCount := 0, 0
	for _, s := range sender.sent {
		var p PushPayload
		_ = json.Unmarshal([]byte(s[len("https://push.example.com/0 "):]), &p)
		switch p.Title {
		case "Download started":
			started++
		case "Download finished":
			finishedCount++
		}
		if p.Badge != 1 {
			t.Fatalf("badge %d, want 1", p.Badge)
		}
	}
	if started != 2 || finishedCount != 3 {
		t.Fatalf("started=%d finished=%d, want 2 and 3", started, finishedCount)
	}
}

func TestDeliverRetriesAndRemovesGone(t *testing.T) {
	sender := &fakeSender{statuses: []int{503, 500, 201}}
	push := newTestPush(t, sender)
	var sub webpush.Subscription
	sub.Endpoint = "https://push.example.com/x"
	stored := StoredSubscription{Subscription: sub}
	_ = push.Store.Put(stored)

	payload := PushPayload{Title: "t", Badge: 3}
	if res := push.Deliver(context.Background(), stored, payload); !res.Ok() {
		t.Fatalf("delivery failed: %+v", res)
	}
	if len(sender.sent) != 3 || sender.sent[0] != sender.sent[2] {
		t.Fatalf("retries must resend the same payload: %v", sender.sent)
	}

	sender.statuses = []int{410}
	if res := push.Deliver(context.Background(), stored, payload); !res.Gone {
		t.Fatalf("expected gone, got %+v", res)
	}
	if _, ok := push.Store.Get(sub.Endpoint); ok {
		t.Fatal("gone subscription was not deleted")
	}
}
