import { useState, useMemo } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { Monitor, Plug, MessageSquare } from "lucide-react";
import { createApiClient } from "../../lib/api";
import { useAppRuntime } from "../../contexts/AppRuntimeContext";
import { FlashMessage } from "../../lib/types";
import { BrandMark } from "../../lib/brand";
import { InstanceNoticeModal } from "../../components/modals/InstanceNoticeModal";
import { SOURCE_CODE_URL } from "../../lib/sourceCode";
import { authScreenSubtitle, authScreenTitle } from "./authScreens";
import { createAuthSubmitHandlers } from "./authSubmitHandlers";
import { AuthScreenForm } from "./AuthForms";
import { useAuthScreen } from "./useAuthScreen";
import { useAuthFormFields, useAuthRequestState } from "./useAuthFormState";
import { useNewsletterUnsubscribe } from "./useNewsletterUnsubscribe";

export function AuthPage(props: { onToken: (token: string) => void; setFlash: (flash: FlashMessage) => void }) {
  const api = useMemo(() => createApiClient(null), []);
  const navigate = useNavigate();
  const location = useLocation();
  const { capabilities, activeServerProfile } = useAppRuntime();
  const [showInstanceNotice, setShowInstanceNotice] = useState(false);
  const authScreen = useAuthScreen(api, location.search);
  const { screen, setScreen } = authScreen;
  const fields = useAuthFormFields();
  const request = useAuthRequestState();
  const unsubscribeMessage = useNewsletterUnsubscribe(api, screen, authScreen.queryToken, request);
  const handlers = createAuthSubmitHandlers({
    api,
    screen,
    setScreen,
    queryToken: authScreen.queryToken,
    setQueryToken: authScreen.setQueryToken,
    canRegister: authScreen.canRegister,
    fields,
    request,
    navigate,
    onToken: props.onToken,
    setFlash: props.setFlash
  });

  return (
    <main className="auth-shell">
      <section className="auth-marketing">
        <Link to="/" className="auth-brand">
          <BrandMark className="brand-mark" title="Meowbert" themeAware />
          <strong>Meowbert AI</strong>
        </Link>
        <h1>Your AI agent.<br />Any task.</h1>
        <ul className="auth-features">
          <li><Monitor size={15} /><span>Its own computer — runs real shell commands and code</span></li>
          <li><Plug size={15} /><span>Connects to Telegram, Discord, and more</span></li>
          <li><MessageSquare size={15} /><span>Full visibility into every step it takes</span></li>
        </ul>
        <div className="auth-footer-links">
          <button type="button" className="landing-footer-link" onClick={() => setShowInstanceNotice(true)}>Your data</button>
          <a className="landing-footer-link" href={SOURCE_CODE_URL} target="_blank" rel="noreferrer">Source code</a>
        </div>
      </section>

      <section className="auth-card card">
        <h2>{authScreenTitle(screen)}</h2>
        <p>{authScreenSubtitle(screen, authScreen.registrationStatus)}</p>
        {capabilities.supportsServerProfiles ? (
          <div className="section-card" style={{ boxShadow: "none", background: "var(--surface-muted)", marginBottom: "1rem" }}>
            <strong>Server</strong>
            <p className="muted-text" style={{ margin: "0.35rem 0 0" }}>
              {activeServerProfile ? `${activeServerProfile.label} (${activeServerProfile.baseUrl})` : "Choose a desktop server profile."}
            </p>
            <button className="btn ghost" type="button" style={{ marginTop: "0.75rem" }} onClick={() => navigate("/servers")}>
              Server Profiles
            </button>
          </div>
        ) : null}
        <AuthScreenForm
          screen={screen}
          setScreen={setScreen}
          fields={fields}
          request={request}
          handlers={handlers}
          registrationStatus={authScreen.registrationStatus}
          canRegister={authScreen.canRegister}
          forgotPasswordEnabled={authScreen.forgotPasswordEnabled}
          unsubscribeMessage={unsubscribeMessage}
          navigate={navigate}
        />
      </section>
      {showInstanceNotice ? <InstanceNoticeModal onClose={() => setShowInstanceNotice(false)} /> : null}
    </main>
  );
}
