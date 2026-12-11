import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type AuthorizationDetails = {
  authorization_id?: string;
  client_name?: string;
  client_uri?: string;
  redirect_uri?: string;
  scope?: string;
  redirect_url?: string;
};

type OAuthMethodResult = {
  data: AuthorizationDetails | null;
  error: { message: string } | null;
};

type OAuthConsentApi = {
  getAuthorizationDetails: (authorizationId: string) => Promise<OAuthMethodResult>;
  approveAuthorization: (authorizationId: string) => Promise<OAuthMethodResult>;
  denyAuthorization: (authorizationId: string) => Promise<OAuthMethodResult>;
};

export default function OAuthConsent() {
  const authorizationId = new URLSearchParams(window.location.search).get("authorization_id") || "";
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !authorizationId || authorizationId.length > 512) {
        setError("This authorization request is invalid or expired.");
        setLoading(false);
        return;
      }
      const oauth = (supabase.auth as unknown as { oauth: OAuthConsentApi }).oauth;
      try {
        const { data, error: requestError } = await oauth.getAuthorizationDetails(authorizationId);
        if (!active) return;
        if (requestError || !data) {
          setError("Unable to load the requesting application's details. The request may have expired.");
        } else if (data.redirect_url) {
          window.location.replace(data.redirect_url);
        } else {
          setDetails(data);
        }
      } catch {
        if (active) setError("Unable to load the authorization request.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [authorizationId]);

  async function decide(approved: boolean) {
    if (!supabase || !authorizationId || busy) return;
    setBusy(true);
    setError("");
    const oauth = (supabase.auth as unknown as { oauth: OAuthConsentApi }).oauth;
    try {
      const response = approved
        ? await oauth.approveAuthorization(authorizationId)
        : await oauth.denyAuthorization(authorizationId);
      if (response.error || !response.data?.redirect_url) {
        setError("The authorization decision could not be completed. Please try again.");
        setBusy(false);
        return;
      }
      window.location.assign(response.data.redirect_url);
    } catch {
      setError("The authorization decision could not be completed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card oauth-consent-card">
        <div className="brand-mark">CM</div>
        <p className="eyebrow">SECURE CONNECTION</p>
        <h1>Connect an application?</h1>
        {loading ? (
          <p className="auth-copy">Checking the authorization request…</p>
        ) : error ? (
          <p className="inline-error" role="alert">{error}</p>
        ) : details ? (
          <>
            <p className="auth-copy"><strong>{details.client_name || "An external application"}</strong> is requesting access to your Convex Memory archive.</p>
            <div className="oauth-detail"><span>Application</span><b>{details.client_name || "Not provided"}</b></div>
            <div className="oauth-detail"><span>Redirect address</span><b>{details.redirect_uri || "Not provided"}</b></div>
            <div className="oauth-detail"><span>Requested permissions</span><b>{details.scope || "No scopes specified"}</b></div>
            <p className="auth-copy">Approving allows this application to use the read-only archive tools on behalf of your signed-in account. Your database row-level security policies still apply.</p>
            <div className="oauth-actions">
              <button className="auth-secondary-button" type="button" disabled={busy} onClick={() => void decide(false)}>Deny</button>
              <button type="button" disabled={busy} onClick={() => void decide(true)}>{busy ? "Processing…" : "Approve access"}</button>
            </div>
          </>
        ) : null}
        <p className="auth-foot">Only approve applications you recognize. You can revoke an application's authorization from your account settings.</p>
      </section>
    </main>
  );
}
