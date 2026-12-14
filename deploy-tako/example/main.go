// A minimal echo server used by the deploy-tako skill's example and tests.
//
//   GET /            -> "hello world"   (or "hello <name>" with ?name=<name>)
//   GET /health      -> {"status":"ok"} (the tako.toml health_path)
//   GET /time        -> the current UTC time as RFC3339
//
// It listens on 0.0.0.0:$PORT (default 8080) because a container that binds 127.0.0.1 is
// unreachable from the Caddy in front of it, which is the classic "deploy succeeds, 502".
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"
)

func handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		name := r.URL.Query().Get("name")
		if name == "" {
			name = "world"
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintf(w, "hello %s\n", name)
	})

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	mux.HandleFunc("/time", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintf(w, "%s\n", time.Now().UTC().Format(time.RFC3339))
	})

	return mux
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("listening on 0.0.0.0:%s", port)
	if err := http.ListenAndServe("0.0.0.0:"+port, handler()); err != nil {
		log.Fatal(err)
	}
}
