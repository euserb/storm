package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	deluge "github.com/gdm85/go-libdeluge"
	"github.com/jessevdk/go-flags"
	storm "github.com/relvacode/storm"
	"github.com/relvacode/storm/webpush"
	"go.uber.org/zap"
)

func signalContext(ctx context.Context) context.Context {
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)

	xCtx, cancel := context.WithCancel(ctx)
	go func() {
		select {
		case <-ctx.Done():
		case <-sig:
			cancel()
		}
		signal.Stop(sig)
	}()

	return xCtx
}

type Duration struct {
	Duration time.Duration
}

func (dur *Duration) UnmarshalFlag(value string) (err error) {
	dur.Duration, err = time.ParseDuration(value)
	return
}

type Path string

func (p *Path) UnmarshalFlag(value string) error {
	if strings.HasSuffix(value, "/") {
		value = strings.TrimSuffix(value, "/")
	}
	if !strings.HasPrefix(value, "/") {
		value = fmt.Sprint("/", value)
	}

	*p = Path(value)
	return nil
}

type ServerOptions struct {
	Listen          string `short:"l" long:"listen" default:":8221" env:"LISTEN_ADDR" description:"The address for the HTTP server"`
	LogStyle        string `long:"log-style" choice:"production" choice:"console" default:"console" env:"LOGGING_STYLE" description:"The style of log messages"`
	BasePath        *Path  `long:"base-path" required:"true" default:"/" env:"STORM_BASE_PATH" description:"Respond to requests from this base URL path"`
	ApiKey          string `long:"api-key" env:"STORM_API_KEY" description:"Set the password required to access the API (enables authentication)"`
	DevelopmentMode bool   `long:"dev-mode" env:"DEV_MODE" description:"Run in development mode"`

	TLSListen   string `long:"tls-listen" default:":443" env:"TLS_LISTEN_ADDR" description:"The address for the HTTPS server, used when a TLS certificate is set. Plain HTTP stays on --listen"`
	TLSCertFile string `long:"tls-cert" env:"TLS_CERT_FILE" description:"PEM certificate chain file. Serve HTTPS when set together with --tls-key"`
	TLSKeyFile  string `long:"tls-key" env:"TLS_KEY_FILE" description:"PEM private key file for --tls-cert"`

	DataDir         string `long:"data-dir" env:"STORM_DATA_DIR" description:"Directory for persistent data (push subscriptions and generated VAPID keys). Push notifications are off when neither this nor VAPID keys are set"`
	VAPIDPublicKey  string `long:"vapid-public-key" env:"VAPID_PUBLIC_KEY" description:"VAPID public key (base64url). Generated in the data directory when not set"`
	VAPIDPrivateKey string `long:"vapid-private-key" env:"VAPID_PRIVATE_KEY" description:"VAPID private key (base64url) for --vapid-public-key"`
	VAPIDSubject    string `long:"vapid-subject" env:"VAPID_SUBJECT" default:"https://github.com/relvacode/storm" description:"Contact URL or mailto: address sent to push services"`

	ShortcutLink string `long:"shortcut-link" env:"STORM_SHORTCUT_LINK" description:"Shared iCloud link (https://www.icloud.com/shortcuts/...) of the Add to Storm shortcut, offered in Settings on iPhone and iPad"`
}

// Validate checks options that must be set together.
func (options *ServerOptions) Validate() error {
	switch {
	case options.TLSCertFile != "" && options.TLSKeyFile == "":
		return fmt.Errorf("--tls-key (TLS_KEY_FILE) is required when --tls-cert (TLS_CERT_FILE) is set")
	case options.TLSCertFile == "" && options.TLSKeyFile != "":
		return fmt.Errorf("--tls-cert (TLS_CERT_FILE) is required when --tls-key (TLS_KEY_FILE) is set")
	case options.VAPIDPublicKey != "" && options.VAPIDPrivateKey == "":
		return fmt.Errorf("--vapid-private-key (VAPID_PRIVATE_KEY) is required when --vapid-public-key (VAPID_PUBLIC_KEY) is set")
	case options.VAPIDPublicKey == "" && options.VAPIDPrivateKey != "":
		return fmt.Errorf("--vapid-public-key (VAPID_PUBLIC_KEY) is required when --vapid-private-key (VAPID_PRIVATE_KEY) is set")
	case options.ShortcutLink != "" && !strings.HasPrefix(options.ShortcutLink, "https://"):
		return fmt.Errorf("--shortcut-link (STORM_SHORTCUT_LINK) must be an https:// URL")
	}
	return nil
}

// TLSEnabled reports whether HTTPS is configured.
func (options *ServerOptions) TLSEnabled() bool {
	return options.TLSCertFile != "" && options.TLSKeyFile != ""
}

// PushService builds the push service, or returns nil when push notifications are not configured.
func (options *ServerOptions) PushService(log *zap.Logger) (*storm.PushService, error) {
	if options.DataDir != "" {
		if err := storm.PrepareDataDir(options.DataDir); err != nil {
			return nil, err
		}
	}

	var keys webpush.VAPIDKeys
	switch {
	case options.VAPIDPublicKey != "":
		keys = webpush.VAPIDKeys{Public: options.VAPIDPublicKey, Private: options.VAPIDPrivateKey}
		if err := keys.Validate(); err != nil {
			return nil, fmt.Errorf("invalid VAPID keys: %w", err)
		}
	case options.DataDir != "":
		var err error
		keys, err = storm.LoadOrCreateVAPIDKeys(options.DataDir)
		if err != nil {
			return nil, err
		}
	default:
		return nil, nil
	}

	if options.DataDir == "" {
		return nil, fmt.Errorf("--data-dir (STORM_DATA_DIR) is required to store push subscriptions")
	}
	store, err := storm.OpenSubscriptionStore(options.DataDir, log)
	if err != nil {
		return nil, err
	}

	return &storm.PushService{
		Store: store,
		Sender: &storm.VAPIDSender{
			Client:  &http.Client{Timeout: 30 * time.Second},
			Keys:    keys,
			Subject: options.VAPIDSubject,
		},
		PublicKey:   keys.Public,
		BasePath:    strings.TrimSuffix(string(*options.BasePath), "/") + "/",
		Log:         log,
		RetryDelays: []time.Duration{2 * time.Second, 4 * time.Second, 8 * time.Second},
	}, nil
}

func (options *ServerOptions) Logger() (*zap.Logger, error) {
	var cfg zap.Config
	switch options.LogStyle {
	case "production":
		cfg = zap.NewProductionConfig()
	case "console":
		cfg = zap.NewDevelopmentConfig()
	default:
		panic("Invalid LogStyle choice")
	}

	cfg.DisableStacktrace = true
	return cfg.Build()
}

// RunHandler serves plain HTTP on --listen and, when a certificate is configured, HTTPS on --tls-listen.
// Both run at the same time; setting --listen to an empty value turns plain HTTP off.
func (options *ServerOptions) RunHandler(ctx context.Context, log *zap.Logger, handler http.Handler, reloader *storm.CertReloader) error {
	type listener struct {
		server *http.Server
		tls    bool
	}
	var listeners []listener

	if options.Listen != "" {
		listeners = append(listeners, listener{server: &http.Server{Addr: options.Listen, Handler: handler}})
	}

	if reloader != nil {
		listeners = append(listeners, listener{
			server: &http.Server{
				Addr:    options.TLSListen,
				Handler: handler,
				TLSConfig: &tls.Config{
					MinVersion:     tls.VersionTLS12,
					GetCertificate: reloader.GetCertificate,
				},
			},
			tls: true,
		})
	}

	if len(listeners) == 0 {
		return fmt.Errorf("nothing to serve: --listen (LISTEN_ADDR) is empty and no TLS certificate is configured")
	}

	errors := make(chan error, len(listeners))
	for _, l := range listeners {
		go func(l listener) {
			var err error
			if l.tls {
				err = l.server.ListenAndServeTLS("", "")
			} else {
				err = l.server.ListenAndServe()
			}
			errors <- fmt.Errorf("%s: %w", l.server.Addr, err)
		}(l)

		scheme := "HTTP"
		if l.tls {
			scheme = "HTTPS"
		}
		log.Info(fmt.Sprintf("Ready to serve %s connections on %s%s", scheme, l.server.Addr, *options.BasePath))
	}

	shutdown := func() {
		timeout, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		for _, l := range listeners {
			_ = l.server.Shutdown(timeout)
		}
	}

	select {
	case <-ctx.Done():
		log.Error("Interrupt signal received. Gracefully shutting down...")
		shutdown()
		return nil
	case err := <-errors:
		// One listener failed (for example the port is taken): stop the others too
		shutdown()
		return err
	}
}

type DelugeOptions struct {
	Version  string `long:"deluge-version" choice:"v1" choice:"v2" default:"v1" env:"DELUGE_RPC_VERSION" description:"The Deluge RPC version"`
	Hostname string `short:"H" long:"hostname" required:"true" env:"DELUGE_RPC_HOSTNAME" description:"The Deluge RPC hostname"`
	Port     uint   `short:"P" long:"port" default:"58846" env:"DELUGE_RPC_PORT" description:"The Deluge RPC port"`
	Username string `short:"u" long:"username" env:"DELUGE_RPC_USERNAME" description:"The Deluge RPC username"`
	Password string `short:"p" long:"password" env:"DELUGE_RPC_PASSWORD" description:"The Deluge RPC password"`

	MaxConnections int       `long:"max-connections" env:"POOL_MAX_CONNECTIONS" required:"true" default:"5" description:"Maximum concurrent Deluge RPC connections"`
	IdleTime       *Duration `long:"idle-time" env:"POOL_IDLE_TIME" required:"true" default:"30s" description:"Close idle Deluge RPC connections after this duration"`
}

func (options *DelugeOptions) Client() storm.DelugeProvider {
	var settings = deluge.Settings{
		Hostname:         options.Hostname,
		Port:             options.Port,
		Login:            options.Username,
		Password:         options.Password,
		ReadWriteTimeout: time.Minute * 5,
	}

	return func() deluge.DelugeClient {

		switch options.Version {
		case "v1":
			return deluge.NewV1(settings)
		case "v2":
			return deluge.NewV2(settings)
		default:
			panic("Invalid Version choice")
		}
	}
}

func (options *DelugeOptions) Pool(log *zap.Logger) *storm.ConnectionPool {
	return storm.NewConnectionPool(log, options.MaxConnections, options.IdleTime.Duration, options.Client())
}

type Options struct {
	ServerOptions
	DelugeOptions
}

func Main() error {
	var options Options
	var parser = flags.NewParser(&options, flags.HelpFlag)

	_, err := parser.Parse()
	if err != nil {
		return err
	}

	log, err := (&options.ServerOptions).Logger()
	if err != nil {
		return err
	}

	defer log.Sync()

	if err := (&options.ServerOptions).Validate(); err != nil {
		return err
	}

	ctx := signalContext(context.Background())

	pool := (&options.DelugeOptions).Pool(log.Named("pool"))
	defer pool.Close()

	if options.DevelopmentMode {
		log.Info("Running in development mode")
	}

	// Check the certificate before anything else starts, so a bad path fails fast and cleanly
	var reloader *storm.CertReloader
	if options.TLSEnabled() {
		reloader, err = storm.NewCertReloader(options.TLSCertFile, options.TLSKeyFile, log.Named("tls"))
		if err != nil {
			return err
		}
	}

	push, err := (&options.ServerOptions).PushService(log.Named("push"))
	if err != nil {
		return err
	}

	apiOptions := []storm.Option{storm.WithShortcutLink(options.ShortcutLink)}
	if push != nil {
		apiOptions = append(apiOptions, storm.WithPush(push))

		notifier := &storm.Notifier{
			Push:     push,
			Pool:     pool,
			Interval: 10 * time.Second,
			Log:      log.Named("notifier"),
		}
		go notifier.Run(ctx)
		log.Info("Push notifications enabled")
		if !options.TLSEnabled() {
			log.Info("Push notifications only work when Storm is reached over HTTPS (here or through a reverse proxy)")
		}
	} else {
		log.Info("Push notifications disabled (set STORM_DATA_DIR to enable them)")
	}

	var (
		apiLog = log.Named("api")
		api    = storm.New(apiLog, pool, (string)(*options.BasePath), options.ServerOptions.ApiKey, options.DevelopmentMode, apiOptions...)
	)

	return (&options.ServerOptions).RunHandler(ctx, apiLog, api, reloader)
}

func main() {
	err := Main()
	if err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
