package storm

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"time"

	deluge "github.com/gdm85/go-libdeluge"
	"github.com/relvacode/storm/webpush"
)

// PushStatusResponse tells the UI whether push is available and, for a given endpoint, its options.
type PushStatusResponse struct {
	Available     bool
	PublicKey     string
	Subscribed    bool
	NotifyOnStart bool
}

// PushSubscribeRequest registers the push subscription of one device.
type PushSubscribeRequest struct {
	Endpoint string
	Keys     struct {
		P256dh string
		Auth   string
	}
	NotifyOnStart bool
}

// PushEndpointRequest identifies the subscription of the requesting device.
type PushEndpointRequest struct {
	Endpoint string
}

// PushOptionsRequest changes the options of an existing subscription.
type PushOptionsRequest struct {
	Endpoint      string
	NotifyOnStart bool
}

var errPushUnavailable = &Error{
	Code:    http.StatusNotImplemented,
	Message: "Push notifications are not configured on this server. Set a data directory (STORM_DATA_DIR) or VAPID keys.",
}

func validateEndpoint(endpoint string) error {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return &Error{Code: http.StatusBadRequest, Message: "The push endpoint must be an https URL"}
	}
	return nil
}

func (api *Api) requirePush() (*PushService, error) {
	if api.push == nil {
		return nil, errPushUnavailable
	}
	return api.push, nil
}

// handle adapts a JSON handler that does not need a Deluge connection.
func handle(f HandlerFunc) http.HandlerFunc {
	return func(rw http.ResponseWriter, r *http.Request) {
		_ = Handle(rw, r, f)
	}
}

func (api *Api) httpPushStatus(r *http.Request) (interface{}, error) {
	if api.push == nil {
		return &PushStatusResponse{Available: false}, nil
	}
	resp := &PushStatusResponse{Available: true, PublicKey: api.push.PublicKey}
	if endpoint := r.URL.Query().Get("endpoint"); endpoint != "" {
		if sub, ok := api.push.Store.Get(endpoint); ok {
			resp.Subscribed = true
			resp.NotifyOnStart = sub.NotifyOnStart
		}
	}
	return resp, nil
}

func (api *Api) httpPushSubscribe(r *http.Request) (interface{}, error) {
	push, err := api.requirePush()
	if err != nil {
		return nil, err
	}

	var req PushSubscribeRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}
	if err := validateEndpoint(req.Endpoint); err != nil {
		return nil, err
	}

	var sub webpush.Subscription
	sub.Endpoint = req.Endpoint
	sub.Keys.P256dh = req.Keys.P256dh
	sub.Keys.Auth = req.Keys.Auth
	if _, _, err := webpush.DecodeUserAgentKeys(sub); err != nil {
		return nil, &Error{Code: http.StatusBadRequest, Message: err.Error()}
	}

	if err := push.Store.Put(StoredSubscription{Subscription: sub, NotifyOnStart: req.NotifyOnStart, Created: time.Now().UTC()}); err != nil {
		return nil, fmt.Errorf("failed to save the push subscription: %w", err)
	}
	return nil, nil
}

func (api *Api) httpPushOptions(r *http.Request) (interface{}, error) {
	push, err := api.requirePush()
	if err != nil {
		return nil, err
	}

	var req PushOptionsRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}
	err = push.Store.SetNotifyOnStart(req.Endpoint, req.NotifyOnStart)
	if errors.Is(err, ErrSubscriptionNotFound) {
		return nil, &Error{Code: http.StatusBadRequest, Message: "This device has no push subscription. Turn notifications off and on again."}
	}
	if err != nil {
		return nil, fmt.Errorf("failed to save the notification option: %w", err)
	}
	return nil, nil
}

func (api *Api) httpPushUnsubscribe(r *http.Request) (interface{}, error) {
	push, err := api.requirePush()
	if err != nil {
		return nil, err
	}

	var req PushEndpointRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}
	if _, err := push.Store.Delete(req.Endpoint); err != nil {
		return nil, fmt.Errorf("failed to delete the push subscription: %w", err)
	}
	return nil, nil
}

func (api *Api) httpPushTest(conn deluge.DelugeClient, r *http.Request) (interface{}, error) {
	push, err := api.requirePush()
	if err != nil {
		return nil, err
	}

	var req PushEndpointRequest
	if err := Read(r, &req); err != nil {
		return nil, err
	}
	sub, ok := push.Store.Get(req.Endpoint)
	if !ok {
		return nil, &Error{Code: http.StatusBadRequest, Message: "This device has no push subscription. Turn notifications off and on again."}
	}

	torrents, err := conn.TorrentsStatus(deluge.StateUnspecified, nil)
	if err != nil {
		return nil, err
	}

	result := push.Deliver(r.Context(), sub, PushPayload{
		Title: "Storm",
		Body:  "Test notification. Notifications work on this device.",
		URL:   push.BasePath,
		Badge: CountDownloading(torrents),
		Tag:   "storm-test",
	})
	switch {
	case result.Ok():
		return nil, nil
	case result.Gone:
		return nil, &Error{Code: http.StatusBadGateway, Message: "The push service no longer knows this device. Turn notifications off and on again."}
	case result.Err != nil:
		return nil, &Error{Code: http.StatusBadGateway, Message: fmt.Sprintf("Could not reach the push service: %v", result.Err)}
	default:
		return nil, &Error{Code: http.StatusBadGateway, Message: fmt.Sprintf("The push service rejected the message (HTTP %d)", result.Status)}
	}
}

// httpLogout expires the API key cookie so the browser asks for the key again.
func (api *Api) httpLogout(rw http.ResponseWriter, _ *http.Request) {
	http.SetCookie(rw, &http.Cookie{
		Name:     ApiAuthCookieName,
		Value:    "",
		Path:     fmt.Sprintf("%s/api", api.pathPrefix),
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		SameSite: http.SameSiteStrictMode,
		HttpOnly: true,
	})
	NoContent(rw)
}
