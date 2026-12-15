import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { LandingShell, Reveal } from '@/modules/landing/components/LandingShell'

/** Unknown client-side routes. Crawlers get a real 404 from public/404.html, which mirrors this page. */
export function NotFoundPage() {
  return (
    <LandingShell title="Page not found | ProdSync">
      <section className="lp-missing">
        <div className="lp-wrap">
          <Reveal>
            <dl aria-label="Error 404">
              <div><dt>Scene</dt><dd>404</dd></div>
              <div><dt>Take</dt><dd>1</dd></div>
              <div><dt>Status</dt><dd>Not found</dd></div>
            </dl>
            <h1>This scene <em>didn&rsquo;t make the cut</em></h1>
            <p>The page you opened doesn&rsquo;t exist, or it has moved. Pick up from the start, or see what&rsquo;s on the call sheet.</p>
            <div className="lp-actions">
              <Link to="/" className="lp-btn"><ArrowLeft size={16} />Back to home</Link>
              <Link to="/pricing" className="lp-btn is-line">See pricing</Link>
              <Link to="/contact" className="lp-btn is-line">Contact us</Link>
            </div>
          </Reveal>
        </div>
      </section>
    </LandingShell>
  )
}
