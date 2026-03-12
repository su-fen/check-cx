package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type contextKey string

type tokenSource string

const (
	userContextKey contextKey = "username"
	AuthCookieName            = "check_cx_auth"

	tokenSourceHeader tokenSource = "header"
	tokenSourceCookie tokenSource = "cookie"
)

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func authCookieSecure(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func newAuthCookie(token string, r *http.Request) *http.Cookie {
	expiresAt := time.Now().Add(24 * time.Hour)
	return &http.Cookie{
		Name:     string(AuthCookieName),
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   authCookieSecure(r),
		SameSite: http.SameSiteLaxMode,
		Expires:  expiresAt,
		MaxAge:   int((24 * time.Hour) / time.Second),
	}
}

func clearAuthCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     string(AuthCookieName),
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   authCookieSecure(r),
		SameSite: http.SameSiteLaxMode,
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
	})
}

// SetAuthCookie sets the auth cookie for the given JWT token.
func SetAuthCookie(w http.ResponseWriter, r *http.Request, token string) {
	http.SetCookie(w, newAuthCookie(token, r))
}

// ClearAuthCookie clears the auth cookie.
func ClearAuthCookie(w http.ResponseWriter, r *http.Request) {
	clearAuthCookie(w, r)
}

func tokenFromRequest(r *http.Request) (string, tokenSource, error) {
	authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
	if authHeader != "" {
		parts := strings.SplitN(authHeader, " ", 2)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "bearer") || strings.TrimSpace(parts[1]) == "" {
			return "", tokenSourceHeader, jwt.ErrTokenMalformed
		}
		return parts[1], tokenSourceHeader, nil
	}

	cookie, err := r.Cookie(string(AuthCookieName))
	if err != nil {
		if errors.Is(err, http.ErrNoCookie) {
			return "", "", http.ErrNoCookie
		}
		return "", "", err
	}
	if strings.TrimSpace(cookie.Value) == "" {
		return "", tokenSourceCookie, jwt.ErrTokenMalformed
	}
	return cookie.Value, tokenSourceCookie, nil
}

// GenerateToken creates a JWT token with 24h expiry.
func GenerateToken(username, secret string) (string, error) {
	claims := jwt.MapClaims{
		"sub": username,
		"exp": time.Now().Add(24 * time.Hour).Unix(),
		"iat": time.Now().Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(secret))
}

// ValidateToken validates a JWT token and returns the username.
func ValidateToken(tokenStr, secret string) (string, error) {
	token, err := jwt.Parse(tokenStr, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, jwt.ErrSignatureInvalid
		}
		return []byte(secret), nil
	})
	if err != nil {
		return "", err
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok || !token.Valid {
		return "", jwt.ErrSignatureInvalid
	}

	sub, err := claims.GetSubject()
	if err != nil {
		return "", err
	}
	return sub, nil
}

// JWTMiddleware returns a chi middleware that validates JWT tokens.
func JWTMiddleware(secret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			tokenStr, source, err := tokenFromRequest(r)
			if err != nil {
				if errors.Is(err, http.ErrNoCookie) {
					writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "missing authentication"})
					return
				}
				if source == tokenSourceCookie {
					clearAuthCookie(w, r)
					writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid token"})
					return
				}
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid authorization header"})
				return
			}

			username, err := ValidateToken(tokenStr, secret)
			if err != nil {
				if source == tokenSourceCookie {
					clearAuthCookie(w, r)
				}
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid token"})
				return
			}

			ctx := context.WithValue(r.Context(), userContextKey, username)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// VerifyHandler handles GET /api/v1/auth/verify.
func VerifyHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		username, _ := r.Context().Value(userContextKey).(string)
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": true,
			"username":      username,
		})
	}
}

// LogoutHandler handles POST /api/v1/auth/logout.
func LogoutHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		clearAuthCookie(w, r)
		writeJSON(w, http.StatusOK, map[string]bool{"authenticated": false})
	}
}

// LoginHandler handles POST /api/v1/auth/login.
func LoginHandler(adminUsername, adminPassword, secret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
			return
		}

		if req.Username != adminUsername || req.Password != adminPassword {
			clearAuthCookie(w, r)
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid credentials"})
			return
		}

		token, err := GenerateToken(req.Username, secret)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to generate token"})
			return
		}

		http.SetCookie(w, newAuthCookie(token, r))
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": true,
			"username":      req.Username,
		})
	}
}
