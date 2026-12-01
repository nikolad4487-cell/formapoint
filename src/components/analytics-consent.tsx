import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useSeoPublic } from '../hooks/use-seo';
import { isPrivatePath } from '../../seo/pages.mjs';
import { isAdminPortal } from '../lib/portal';
import { Button } from './ui/button';
const key = 'fp-analytics-consent-v1';
type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
export function AnalyticsConsent() {
  const { pathname } = useLocation(),
    publicPage = !isPrivatePath(pathname) && !isAdminPortal();
  const seo = useSeoPublic(publicPage),
    id = seo.data?.integrations.ga_measurement_id;
  const [choice, setChoice] = useState<boolean | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      return saved && Date.now() - saved.at < 365 * 86400000 ? saved.allowed : null;
    } catch {
      return null;
    }
  });
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const open = () => setEditing(true);
    window.addEventListener('fp-analytics-settings', open);
    return () => window.removeEventListener('fp-analytics-settings', open);
  }, []);
  useEffect(() => {
    if (!id || !/^G-[A-Z0-9]+$/.test(id)) return;
    const w = window as AnalyticsWindow;
    (w as unknown as Record<string, unknown>)[`ga-disable-${id}`] = choice !== true || !publicPage;
    if (choice !== true || !publicPage) return;
    w.dataLayer ||= [];
    w.gtag ||= function () {
      w.dataLayer!.push(arguments);
    };
    if (!document.getElementById('fp-ga-script')) {
      const script = document.createElement('script');
      script.id = 'fp-ga-script';
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
      document.head.appendChild(script);
      w.gtag('js', new Date());
      w.gtag('config', id, {
        send_page_view: false,
        page_location: 'https://www.formapoint.online' + pathname,
        page_referrer: 'https://www.formapoint.online/',
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
    }
    // Public paths only: never send account/order paths, URL query strings or fragments.
    w.gtag('event', 'page_view', {
      page_location: 'https://www.formapoint.online' + pathname,
      page_path: pathname,
      page_referrer: 'https://www.formapoint.online/',
      page_title: document.title,
    });
  }, [id, choice, publicPage, pathname]);
  if (!publicPage || !id || !/^G-[A-Z0-9]+$/.test(id)) return null;
  const choose = (allowed: boolean) => {
    localStorage.setItem(key, JSON.stringify({ allowed, at: Date.now() }));
    setChoice(allowed);
    setEditing(false);
    if (!allowed) {
      for (const name of document.cookie
        .split(';')
        .map((c) => c.trim().split('=')[0])
        .filter((n) => n === '_ga' || n.startsWith('_ga_'))) {
        for (const domain of ['', '; domain=.formapoint.online', '; domain=' + location.hostname])
          document.cookie = name + '=; Max-Age=0; path=/' + domain;
      }
    }
  };
  return (
    <>
      {(choice === null || editing) && (
        <section className="analytics-consent panel" aria-label="Privola za analitiku">
          <p>
            Uz vaše dopuštenje koristimo Google Analytics za mjerenje posjeta javnim stranicama.
            Kupnja i račun rade i bez analitike.{' '}
            <a href="/pravila-privatnosti">Pravila privatnosti</a>
          </p>
          <div className="actions">
            <Button onClick={() => choose(true)}>Prihvati analitiku</Button>
            <Button variant="outline" onClick={() => choose(false)}>
              Odbij analitiku
            </Button>
          </div>
        </section>
      )}
      <button className="analytics-settings" onClick={() => setEditing(true)}>
        Postavke analitike
      </button>
    </>
  );
}
