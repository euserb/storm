package storm

import (
	"crypto/tls"
	"fmt"
	"os"
	"sync"
	"time"

	"go.uber.org/zap"
)

// CertReloader serves a TLS certificate from PEM files and picks up renewed files without a restart.
// It checks the files' modification times at most once per CheckEvery, during a TLS handshake.
type CertReloader struct {
	certPath   string
	keyPath    string
	CheckEvery time.Duration
	log        *zap.Logger
	now        func() time.Time

	mu        sync.Mutex
	cert      *tls.Certificate
	certMod   time.Time
	keyMod    time.Time
	lastCheck time.Time
}

func modTime(path string) (time.Time, error) {
	info, err := os.Stat(path)
	if err != nil {
		return time.Time{}, err
	}
	return info.ModTime(), nil
}

// NewCertReloader loads the certificate chain and private key. Errors name the failing file.
func NewCertReloader(certPath, keyPath string, log *zap.Logger) (*CertReloader, error) {
	r := &CertReloader{
		certPath:   certPath,
		keyPath:    keyPath,
		CheckEvery: time.Minute,
		log:        log,
		now:        time.Now,
	}
	if err := r.load(); err != nil {
		return nil, err
	}
	return r, nil
}

func (r *CertReloader) load() error {
	certMod, err := modTime(r.certPath)
	if err != nil {
		return fmt.Errorf("failed to read TLS certificate %s: %w", r.certPath, err)
	}
	keyMod, err := modTime(r.keyPath)
	if err != nil {
		return fmt.Errorf("failed to read TLS private key %s: %w", r.keyPath, err)
	}
	cert, err := tls.LoadX509KeyPair(r.certPath, r.keyPath)
	if err != nil {
		return fmt.Errorf("failed to load TLS certificate %s with key %s: %w", r.certPath, r.keyPath, err)
	}
	r.cert = &cert
	r.certMod = certMod
	r.keyMod = keyMod
	r.lastCheck = r.now()
	return nil
}

// GetCertificate implements tls.Config.GetCertificate.
func (r *CertReloader) GetCertificate(*tls.ClientHelloInfo) (*tls.Certificate, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	now := r.now()
	if now.Sub(r.lastCheck) < r.CheckEvery {
		return r.cert, nil
	}
	r.lastCheck = now

	certMod, certErr := modTime(r.certPath)
	keyMod, keyErr := modTime(r.keyPath)
	if certErr != nil || keyErr != nil {
		r.log.Warn("Could not check TLS files for changes; keeping the current certificate",
			zap.String("cert", r.certPath), zap.String("key", r.keyPath))
		return r.cert, nil
	}
	if certMod.Equal(r.certMod) && keyMod.Equal(r.keyMod) {
		return r.cert, nil
	}

	previous, prevCertMod, prevKeyMod := r.cert, r.certMod, r.keyMod
	if err := r.load(); err != nil {
		// Possibly mid-renewal (one file replaced, the other not yet). Try again at the next check.
		r.log.Warn("Renewed TLS files could not be loaded; keeping the current certificate",
			zap.String("cert", r.certPath), zap.String("key", r.keyPath))
		r.cert, r.certMod, r.keyMod = previous, prevCertMod, prevKeyMod
		r.lastCheck = now
		return r.cert, nil
	}
	r.log.Info("Loaded renewed TLS certificate", zap.String("cert", r.certPath))
	return r.cert, nil
}
