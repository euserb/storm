package storm

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/relvacode/storm/webpush"
	"go.uber.org/zap"
)

const (
	subscriptionsFile = "subscriptions.json"
	vapidKeysFile     = "vapid.json"
)

// ErrSubscriptionNotFound is returned when no subscription exists for an endpoint.
var ErrSubscriptionNotFound = errors.New("no push subscription exists for this endpoint")

// StoredSubscription is a push subscription of one device with its notification options.
type StoredSubscription struct {
	webpush.Subscription
	// NotifyOnStart enables "download started" notifications for this device
	NotifyOnStart bool
	Created       time.Time
}

type subscriptionsFileContent struct {
	Version       int
	Subscriptions []StoredSubscription
}

// SubscriptionStore keeps push subscriptions by endpoint and saves them to a JSON file after every change.
type SubscriptionStore struct {
	path string
	mu   sync.Mutex
	subs map[string]StoredSubscription
}

// writeFileAtomic writes data to path through a temporary file so a crash never leaves a partial file.
// The file is readable and writable by the owner only.
func writeFileAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer func() { _ = os.Remove(tmpName) }()

	if err := tmp.Chmod(0600); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}

// OpenSubscriptionStore loads the subscriptions saved in dir.
// A file that cannot be parsed is kept under a new name and the store starts empty.
func OpenSubscriptionStore(dir string, log *zap.Logger) (*SubscriptionStore, error) {
	store := &SubscriptionStore{
		path: filepath.Join(dir, subscriptionsFile),
		subs: map[string]StoredSubscription{},
	}

	data, err := os.ReadFile(store.path)
	if errors.Is(err, os.ErrNotExist) {
		return store, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to read %s: %w", store.path, err)
	}

	var content subscriptionsFileContent
	if err := json.Unmarshal(data, &content); err != nil {
		corrupt := fmt.Sprintf("%s.corrupt-%d", store.path, time.Now().Unix())
		if renameErr := os.Rename(store.path, corrupt); renameErr != nil {
			return nil, fmt.Errorf("push subscriptions file %s is corrupt and could not be moved: %w", store.path, renameErr)
		}
		log.Warn("Push subscriptions file is corrupt; starting with no subscriptions",
			zap.String("path", store.path), zap.String("kept_as", corrupt), zap.Error(err))
		return store, nil
	}

	for _, s := range content.Subscriptions {
		if s.Endpoint != "" {
			store.subs[s.Endpoint] = s
		}
	}
	return store, nil
}

func (s *SubscriptionStore) saveLocked() error {
	content := subscriptionsFileContent{Version: 1, Subscriptions: s.sortedLocked()}
	data, err := json.MarshalIndent(&content, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(s.path, data)
}

func (s *SubscriptionStore) sortedLocked() []StoredSubscription {
	list := make([]StoredSubscription, 0, len(s.subs))
	for _, sub := range s.subs {
		list = append(list, sub)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Endpoint < list[j].Endpoint })
	return list
}

// Put stores a subscription, replacing any existing entry for the same endpoint.
func (s *SubscriptionStore) Put(sub StoredSubscription) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if sub.Created.IsZero() {
		sub.Created = time.Now().UTC()
	}
	previous, existed := s.subs[sub.Endpoint]
	s.subs[sub.Endpoint] = sub

	if err := s.saveLocked(); err != nil {
		if existed {
			s.subs[sub.Endpoint] = previous
		} else {
			delete(s.subs, sub.Endpoint)
		}
		return err
	}
	return nil
}

// Delete removes the subscription for an endpoint. It reports whether one existed.
func (s *SubscriptionStore) Delete(endpoint string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	previous, ok := s.subs[endpoint]
	if !ok {
		return false, nil
	}
	delete(s.subs, endpoint)
	if err := s.saveLocked(); err != nil {
		s.subs[endpoint] = previous
		return true, err
	}
	return true, nil
}

// SetNotifyOnStart changes the started-notification option of an existing subscription.
func (s *SubscriptionStore) SetNotifyOnStart(endpoint string, on bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	sub, ok := s.subs[endpoint]
	if !ok {
		return ErrSubscriptionNotFound
	}
	previous := sub.NotifyOnStart
	sub.NotifyOnStart = on
	s.subs[endpoint] = sub
	if err := s.saveLocked(); err != nil {
		sub.NotifyOnStart = previous
		s.subs[endpoint] = sub
		return err
	}
	return nil
}

// Get returns the subscription for an endpoint.
func (s *SubscriptionStore) Get(endpoint string) (StoredSubscription, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sub, ok := s.subs[endpoint]
	return sub, ok
}

// All returns every subscription, ordered by endpoint.
func (s *SubscriptionStore) All() []StoredSubscription {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sortedLocked()
}

// LoadOrCreateVAPIDKeys reads the VAPID keys saved in dir, or generates and saves new ones.
func LoadOrCreateVAPIDKeys(dir string) (webpush.VAPIDKeys, error) {
	path := filepath.Join(dir, vapidKeysFile)

	data, err := os.ReadFile(path)
	if err == nil {
		var keys webpush.VAPIDKeys
		if err := json.Unmarshal(data, &keys); err != nil {
			return keys, fmt.Errorf("VAPID key file %s is not valid JSON", path)
		}
		if err := keys.Validate(); err != nil {
			return keys, fmt.Errorf("VAPID key file %s: %w", path, err)
		}
		return keys, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return webpush.VAPIDKeys{}, fmt.Errorf("failed to read %s: %w", path, err)
	}

	keys, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return keys, err
	}
	data, err = json.MarshalIndent(&keys, "", "  ")
	if err != nil {
		return keys, err
	}
	if err := writeFileAtomic(path, data); err != nil {
		return keys, fmt.Errorf("failed to save VAPID keys to %s: %w", path, err)
	}
	return keys, nil
}

// PrepareDataDir creates the data directory if needed and checks that it is writable.
func PrepareDataDir(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("data directory %s could not be created: %w", dir, err)
	}
	f, err := os.CreateTemp(dir, ".write-test-*")
	if err != nil {
		return fmt.Errorf("data directory %s is not writable: %w", dir, err)
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return nil
}
