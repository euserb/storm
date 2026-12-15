package webpush

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"encoding/json"
	"math/big"
	"strings"
	"testing"
	"time"
)

func mustDecode(t *testing.T, s string) []byte {
	t.Helper()
	b, err := DecodeBase64URL(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// TestEncryptRFC8291 checks Encrypt against the example in RFC 8291 section 5 and appendix A.
func TestEncryptRFC8291(t *testing.T) {
	var sub Subscription
	sub.Endpoint = "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV"
	sub.Keys.P256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
	sub.Keys.Auth = "BTBZMqHH6r4Tts7J_aSIgg"

	serverKey := privateKeyFromScalar(mustDecode(t, "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"))
	salt := mustDecode(t, "DGv6ra1nlYgDCS1FRnbzlw")

	got, err := Encrypt(sub, []byte("When I grow up, I want to be a watermelon"), salt, serverKey)
	if err != nil {
		t.Fatal(err)
	}

	want := "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
		"mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
		"pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
	if encode(got) != want {
		t.Fatalf("ciphertext mismatch\n got: %s\nwant: %s", encode(got), want)
	}
}

func TestGenerateAndValidate(t *testing.T) {
	keys, err := GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	if err := keys.Validate(); err != nil {
		t.Fatal(err)
	}

	other, _ := GenerateVAPIDKeys()
	mixed := VAPIDKeys{Public: other.Public, Private: keys.Private}
	if mixed.Validate() == nil {
		t.Fatal("mismatched keys were accepted")
	}
}

func TestVAPIDAuthorizationSignature(t *testing.T) {
	keys, _ := GenerateVAPIDKeys()
	now := time.Unix(1700000000, 0)

	header, err := VAPIDAuthorization("https://push.example.com/send/abc?x=1", keys, "https://example.com", now)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(header, "vapid t=") || !strings.HasSuffix(header, ", k="+keys.Public) {
		t.Fatalf("unexpected header %q", header)
	}

	token := strings.TrimSuffix(strings.TrimPrefix(header, "vapid t="), ", k="+keys.Public)
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		t.Fatalf("token has %d parts", len(parts))
	}

	var claims struct {
		Aud string
		Exp int64
		Sub string
	}
	if err := json.Unmarshal(mustDecode(t, parts[1]), &claims); err != nil {
		t.Fatal(err)
	}
	if claims.Aud != "https://push.example.com" || claims.Sub != "https://example.com" || claims.Exp != now.Add(jwtLifetime).Unix() {
		t.Fatalf("unexpected claims %+v", claims)
	}

	pub := mustDecode(t, keys.Public)
	x, y := elliptic.Unmarshal(elliptic.P256(), pub)
	sig := mustDecode(t, parts[2])
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	ok := ecdsa.Verify(&ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}, digest[:],
		new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
	if !ok {
		t.Fatal("signature does not verify")
	}
}

func TestRejectsBadSubscription(t *testing.T) {
	var sub Subscription
	sub.Keys.P256dh = "AAAA"
	sub.Keys.Auth = "BTBZMqHH6r4Tts7J_aSIgg"
	if _, _, err := DecodeUserAgentKeys(sub); err == nil {
		t.Fatal("short key accepted")
	}
	if _, err := VAPIDAuthorization("http://push.example.com/x", VAPIDKeys{}, "s", time.Now()); err == nil {
		t.Fatal("http endpoint accepted")
	}
}
