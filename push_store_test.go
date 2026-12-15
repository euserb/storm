package storm

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/relvacode/storm/webpush"
	"go.uber.org/zap"
)

func testSub(i int, notifyOnStart bool) StoredSubscription {
	var sub webpush.Subscription
	sub.Endpoint = fmt.Sprintf("https://push.example.com/%d", i)
	sub.Keys.P256dh = fmt.Sprintf("key-%d", i)
	sub.Keys.Auth = fmt.Sprintf("auth-%d", i)
	return StoredSubscription{Subscription: sub, NotifyOnStart: notifyOnStart, Created: time.Unix(int64(1000+i), 0).UTC()}
}

func TestSubscriptionStoreRoundTrip(t *testing.T) {
	dir := t.TempDir()
	store, err := OpenSubscriptionStore(dir, zap.NewNop())
	if err != nil {
		t.Fatal(err)
	}
	var want []StoredSubscription
	for i := 0; i < 5; i++ {
		s := testSub(i, i%2 == 0)
		want = append(want, s)
		if err := store.Put(s); err != nil {
			t.Fatal(err)
		}
	}

	reopened, err := OpenSubscriptionStore(dir, zap.NewNop())
	if err != nil {
		t.Fatal(err)
	}
	if got := reopened.All(); !reflect.DeepEqual(got, want) {
		t.Fatalf("round trip mismatch\n got %+v\nwant %+v", got, want)
	}

	info, err := os.Stat(filepath.Join(dir, subscriptionsFile))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("file mode %v, want 0600", info.Mode().Perm())
	}
}

func TestSubscriptionStoreOverwriteAndOptions(t *testing.T) {
	store, _ := OpenSubscriptionStore(t.TempDir(), zap.NewNop())
	_ = store.Put(testSub(1, false))
	updated := testSub(1, true)
	updated.Keys.Auth = "new-auth"
	_ = store.Put(updated)

	all := store.All()
	if len(all) != 1 || all[0].Keys.Auth != "new-auth" || !all[0].NotifyOnStart {
		t.Fatalf("overwrite failed: %+v", all)
	}

	if err := store.SetNotifyOnStart(all[0].Endpoint, false); err != nil {
		t.Fatal(err)
	}
	if s, _ := store.Get(all[0].Endpoint); s.NotifyOnStart {
		t.Fatal("option not changed")
	}
	if err := store.SetNotifyOnStart("https://push.example.com/missing", true); err != ErrSubscriptionNotFound {
		t.Fatalf("want ErrSubscriptionNotFound, got %v", err)
	}
}

func TestSubscriptionStoreCorruptFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, subscriptionsFile), []byte("{not json"), 0600); err != nil {
		t.Fatal(err)
	}
	store, err := OpenSubscriptionStore(dir, zap.NewNop())
	if err != nil {
		t.Fatal(err)
	}
	if len(store.All()) != 0 {
		t.Fatal("corrupt store not empty")
	}
	entries, _ := os.ReadDir(dir)
	kept := false
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), subscriptionsFile+".corrupt-") {
			kept = true
		}
	}
	if !kept {
		t.Fatal("corrupt file was not kept")
	}
}

func TestVAPIDKeysPersisted(t *testing.T) {
	dir := t.TempDir()
	first, err := LoadOrCreateVAPIDKeys(dir)
	if err != nil {
		t.Fatal(err)
	}
	second, err := LoadOrCreateVAPIDKeys(dir)
	if err != nil {
		t.Fatal(err)
	}
	if first != second {
		t.Fatal("keys were not reused")
	}
}
