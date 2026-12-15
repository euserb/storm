// Package webpush sends Web Push messages (RFC 8030) with VAPID authentication (RFC 8292)
// and aes128gcm payload encryption (RFC 8291). It only uses the Go standard library.
package webpush

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	recordSize   = 4096
	maxPlaintext = recordSize - 16 - 1 // tag and padding delimiter
	jwtLifetime  = 12 * time.Hour
)

// VAPIDKeys is a P-256 key pair encoded as base64url without padding.
// Public is the uncompressed point (65 bytes), Private the scalar (32 bytes).
type VAPIDKeys struct {
	Public  string
	Private string
}

// Subscription is the part of a browser PushSubscription needed to send a message.
type Subscription struct {
	Endpoint string
	Keys     struct {
		P256dh string
		Auth   string
	}
}

// Message is a push message to send.
type Message struct {
	// TTL in seconds the push service keeps the message for an offline device
	TTL int
	// Urgency is one of very-low, low, normal, high. Empty means normal.
	Urgency string
	// Topic replaces an undelivered message with the same topic. Optional, at most 32 base64url characters.
	Topic   string
	Payload []byte
}

// DecodeBase64URL decodes base64url or standard base64, with or without padding.
func DecodeBase64URL(s string) ([]byte, error) {
	s = strings.TrimRight(strings.TrimSpace(s), "=")
	s = strings.NewReplacer("+", "-", "/", "_").Replace(s)
	return base64.RawURLEncoding.DecodeString(s)
}

func encode(b []byte) string {
	return base64.RawURLEncoding.EncodeToString(b)
}

// GenerateVAPIDKeys creates a new random key pair.
func GenerateVAPIDKeys() (VAPIDKeys, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return VAPIDKeys{}, err
	}
	return VAPIDKeys{
		Public:  encode(elliptic.Marshal(elliptic.P256(), key.X, key.Y)),
		Private: encode(key.D.FillBytes(make([]byte, 32))),
	}, nil
}

// PrivateKey parses the private key and checks that it matches the public key.
func (k VAPIDKeys) PrivateKey() (*ecdsa.PrivateKey, error) {
	d, err := DecodeBase64URL(k.Private)
	if err != nil || len(d) != 32 {
		return nil, errors.New("VAPID private key must be 32 bytes encoded as base64url")
	}
	key := privateKeyFromScalar(d)

	pub, err := DecodeBase64URL(k.Public)
	if err != nil {
		return nil, errors.New("VAPID public key is not valid base64url")
	}
	if !bytes.Equal(pub, elliptic.Marshal(elliptic.P256(), key.X, key.Y)) {
		return nil, errors.New("VAPID public key does not match the private key")
	}
	return key, nil
}

// Validate checks that the keys form a valid P-256 pair.
func (k VAPIDKeys) Validate() error {
	_, err := k.PrivateKey()
	return err
}

func privateKeyFromScalar(d []byte) *ecdsa.PrivateKey {
	curve := elliptic.P256()
	x, y := curve.ScalarBaseMult(d)
	return &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{Curve: curve, X: x, Y: y},
		D:         new(big.Int).SetBytes(d),
	}
}

// DecodeUserAgentKeys decodes and checks the p256dh public key and the auth secret of a subscription.
func DecodeUserAgentKeys(sub Subscription) (uaPublic []byte, authSecret []byte, err error) {
	uaPublic, err = DecodeBase64URL(sub.Keys.P256dh)
	if err != nil || len(uaPublic) != 65 || uaPublic[0] != 4 {
		return nil, nil, errors.New("subscription key p256dh must be an uncompressed P-256 public key")
	}
	x, y := elliptic.Unmarshal(elliptic.P256(), uaPublic)
	if x == nil || y == nil {
		return nil, nil, errors.New("subscription key p256dh is not a point on P-256")
	}
	authSecret, err = DecodeBase64URL(sub.Keys.Auth)
	if err != nil || len(authSecret) != 16 {
		return nil, nil, errors.New("subscription key auth must be 16 bytes")
	}
	return uaPublic, authSecret, nil
}

func hmacSHA256(key []byte, parts ...[]byte) []byte {
	h := hmac.New(sha256.New, key)
	for _, p := range parts {
		h.Write(p)
	}
	return h.Sum(nil)
}

// Encrypt encrypts a payload for one subscription as a single aes128gcm record (RFC 8291).
// salt must be 16 bytes and serverKey a fresh P-256 key; both are random in normal use.
func Encrypt(sub Subscription, payload []byte, salt []byte, serverKey *ecdsa.PrivateKey) ([]byte, error) {
	if len(payload) > maxPlaintext {
		return nil, fmt.Errorf("payload is %d bytes, at most %d are allowed", len(payload), maxPlaintext)
	}
	if len(salt) != 16 {
		return nil, errors.New("salt must be 16 bytes")
	}

	uaPublic, authSecret, err := DecodeUserAgentKeys(sub)
	if err != nil {
		return nil, err
	}

	curve := elliptic.P256()
	ux, uy := elliptic.Unmarshal(curve, uaPublic)
	sx, _ := curve.ScalarMult(ux, uy, serverKey.D.FillBytes(make([]byte, 32)))
	ecdhSecret := sx.FillBytes(make([]byte, 32))
	asPublic := elliptic.Marshal(curve, serverKey.X, serverKey.Y)

	// IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
	prkKey := hmacSHA256(authSecret, ecdhSecret)
	keyInfo := append(append(append([]byte("WebPush: info\x00"), uaPublic...), asPublic...), 1)
	ikm := hmacSHA256(prkKey, keyInfo)

	prk := hmacSHA256(salt, ikm)
	cek := hmacSHA256(prk, []byte("Content-Encoding: aes128gcm\x00\x01"))[:16]
	nonce := hmacSHA256(prk, []byte("Content-Encoding: nonce\x00\x01"))[:12]

	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	// Last (and only) record: payload followed by the 0x02 padding delimiter
	plaintext := append(append([]byte{}, payload...), 2)
	ciphertext := gcm.Seal(nil, nonce, plaintext, nil)

	header := make([]byte, 0, 21+len(asPublic))
	header = append(header, salt...)
	var rs [4]byte
	binary.BigEndian.PutUint32(rs[:], recordSize)
	header = append(header, rs[:]...)
	header = append(header, byte(len(asPublic)))
	header = append(header, asPublic...)

	return append(header, ciphertext...), nil
}

// VAPIDAuthorization returns the Authorization header value for a push service endpoint.
func VAPIDAuthorization(endpoint string, keys VAPIDKeys, subject string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return "", errors.New("push endpoint must be an https URL")
	}

	key, err := keys.PrivateKey()
	if err != nil {
		return "", err
	}

	header := encode([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, err := json.Marshal(map[string]interface{}{
		"aud": u.Scheme + "://" + u.Host,
		"exp": now.Add(jwtLifetime).Unix(),
		"sub": subject,
	})
	if err != nil {
		return "", err
	}

	signingInput := header + "." + encode(claims)
	digest := sha256.Sum256([]byte(signingInput))
	r, s, err := ecdsa.Sign(rand.Reader, key, digest[:])
	if err != nil {
		return "", err
	}
	sig := append(r.FillBytes(make([]byte, 32)), s.FillBytes(make([]byte, 32))...)

	return fmt.Sprintf("vapid t=%s.%s, k=%s", signingInput, encode(sig), keys.Public), nil
}

// Send encrypts and posts a message to the push service of a subscription.
// It returns the HTTP status code of the push service; err is only set when no response was received.
func Send(ctx context.Context, client *http.Client, sub Subscription, keys VAPIDKeys, subject string, msg Message) (int, error) {
	auth, err := VAPIDAuthorization(sub.Endpoint, keys, subject, time.Now())
	if err != nil {
		return 0, err
	}

	salt := make([]byte, 16)
	if _, err := io.ReadFull(rand.Reader, salt); err != nil {
		return 0, err
	}
	serverKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return 0, err
	}
	body, err := Encrypt(sub, msg.Payload, salt, serverKey)
	if err != nil {
		return 0, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	ttl := msg.TTL
	if ttl <= 0 {
		ttl = 24 * 60 * 60
	}
	req.Header.Set("Authorization", auth)
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", strconv.Itoa(ttl))
	if msg.Urgency != "" {
		req.Header.Set("Urgency", msg.Urgency)
	}
	if msg.Topic != "" {
		req.Header.Set("Topic", msg.Topic)
	}

	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
	_ = resp.Body.Close()

	return resp.StatusCode, nil
}
