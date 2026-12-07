import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ThemeSwitch } from "../../components/theme/ThemeSwitch";
import { BrandMark } from "../../lib/brand";
import { ThemeMode } from "../../lib/types";
import { apiBaseUrl } from "../../lib/runtime";

const TOKEN_KEY = "meowbert_token";

interface Announcement {
  id: string;
  title: string;
  body: string;
  notify: boolean;
  created_at: string;
}

interface AnnouncementsPageProps {
  themeMode: ThemeMode;
  setThemeMode: (theme: ThemeMode) => void;
}

export function AnnouncementsPage(props: AnnouncementsPageProps) {
  const isLoggedIn = Boolean(localStorage.getItem(TOKEN_KEY));
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    fetch(`${apiBaseUrl()}/api/announcements`)
      .then((r) => r.json())
      .then((data: { announcements: Announcement[] }) => setAnnouncements(data.announcements))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  return (
    <main className="landing">
      <header className="landing-nav">
        <div className="brand">
          <BrandMark className="brand-mark" title="Meowbert" themeAware />
          <strong>Meowbert AI</strong>
        </div>
        <div className="landing-nav-actions">
          <ThemeSwitch themeMode={props.themeMode} setThemeMode={props.setThemeMode} />
          <Link className="btn ghost" to="/changelog">
            What&apos;s new
          </Link>
          <Link className="btn ghost" to="/">
            {isLoggedIn ? "Back to app" : "Home"}
          </Link>
          {!isLoggedIn && (
            <Link className="btn primary" to="/auth">
              Sign in
            </Link>
          )}
        </div>
      </header>

      <section className="public-doc-container">
        <h1 className="public-doc-title">Announcements</h1>
        {isLoading ? (
          <p className="muted-text">Loading…</p>
        ) : announcements.length === 0 ? (
          <p className="muted-text">No announcements yet.</p>
        ) : (
          <div className="announcement-list">
            {announcements.map((a) => (
              <article key={a.id} className="announcement-card">
                <div className="announcement-card-head">
                  <h3>{a.title}</h3>
                  <span className="muted-text announcement-card-date">
                    {new Date(a.created_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="announcement-card-body">{a.body}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
