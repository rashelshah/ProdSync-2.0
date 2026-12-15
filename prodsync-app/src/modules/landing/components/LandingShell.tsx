import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { MotionConfig, motion } from 'motion/react'
import { ArrowRight, Check, Menu, Moon, Sun, X } from 'lucide-react'
import chairDark from '@/assets/landing-chair-dark.webp'
import chairLight from '@/assets/landing-chair-light.webp'
import chairCropDark from '@/assets/landing-chair-crop-dark.webp'
import chairCropLight from '@/assets/landing-chair-crop-light.webp'
import heroDark from '@/assets/landing-film-set-dark.webp'
import heroLight from '@/assets/landing-film-set-light.webp'
import heroPhoneDark from '@/assets/landing-film-set-phone-dark.webp'
import heroPhoneLight from '@/assets/landing-film-set-phone-light.webp'
import slateDark from '@/assets/landing-slate-dark.webp'
import slateLight from '@/assets/landing-slate-light.webp'
import { useTheme } from '@/components/theme/ThemeProvider'
import { FooterBranding } from '@/modules/landing/components/FooterBranding'
import { PRICING_PLANS } from '@/modules/landing/data/pricingConfig'
import '@/modules/landing/landing.css'

const NO_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

/** [wide, phone] per theme: white on black for dark, black on white for light. NO_IMAGE keeps phones from downloading the wide one. */
const ART = {
  hero: { dark: [heroDark, heroPhoneDark], light: [heroLight, heroPhoneLight] },
  slate: { dark: [slateDark, NO_IMAGE], light: [slateLight, NO_IMAGE] },
  chair: { dark: [chairDark, chairCropDark], light: [chairLight, chairCropLight] },
  chairCrop: { dark: [chairCropDark, chairCropDark], light: [chairCropLight, chairCropLight] },
}

export function Art({ name, eager }: { name: keyof typeof ART; eager?: boolean }) {
  const [wide, phone] = ART[name][useTheme().theme]
  return (
    <picture>
      <source media={phone === NO_IMAGE ? '(min-width: 900px)' : '(min-width: 600px)'} srcSet={wide} />
      <img src={phone} alt="" fetchPriority={eager ? 'high' : undefined} loading={eager ? undefined : 'lazy'} />
    </picture>
  )
}

export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  )
}

export function StartButton({ children, className = 'lp-btn' }: { children: ReactNode; className?: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" className={className} onClick={() => navigate('/auth')}>
      {children}
    </button>
  )
}

/** The three plans side by side. `full` adds what each one includes. */
export function Plans({ full }: { full?: boolean }) {
  return (
    <ul className="lp-plans">
      {PRICING_PLANS.map(plan => (
        <li key={plan.id} data-pick={plan.recommended || undefined}>
          <h3>{plan.name}{plan.recommended ? <small>{plan.recommendedLabel}</small> : null}</h3>
          <p>{plan.tagline}</p>
          <dl>
            <div><dd>{plan.projectLimit}</dd><dt>active projects</dt></div>
            <div><dd>{plan.departmentLimit}</dd><dt>departments in each</dt></div>
          </dl>
          {full ? (
            // the first three benefits repeat the numbers above and the line under the plans
            <ul>{plan.benefits.slice(3).map(benefit => <li key={benefit}><Check size={16} aria-hidden="true" />{benefit}</li>)}</ul>
          ) : null}
          <div className="lp-plan-end">
            <span>Price {plan.pricePlaceholder.toLowerCase()}</span>
            <StartButton>{plan.ctaText}<ArrowRight size={16} /></StartButton>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function ContactLinks() {
  return (
    <p className="lp-contact">
      <a href="tel:+919176011604">+91 91760 11604</a>
      <a href="mailto:dhruva@tubelightmediaworks.com">dhruva@tubelightmediaworks.com</a>
    </p>
  )
}

// `page` is where the link goes from outside the landing page, when that is not the landing section itself.
const NAV: { label: string; href: string; page?: string }[] = [
  { label: 'Features', href: '#features' },
  { label: 'Departments', href: '#modules' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'About', href: '#about', page: '/about' },
]

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation()
  return NAV.map(({ label, href, page }) => {
    if (pathname === '/' && href.startsWith('#')) return <a key={label} href={href} onClick={onNavigate}>{label}</a>
    const to = page ?? (href.startsWith('#') ? `/${href}` : href)
    return <Link key={label} to={to} onClick={onNavigate} aria-current={to === pathname ? 'page' : undefined}>{label}</Link>
  })
}

function Header() {
  const { theme, toggleTheme } = useTheme()
  const [solid, setSolid] = useState(false)
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header className="lp-header" data-solid={solid || open || undefined}>
      <div className="lp-wrap">
        {pathname === '/' ? <a href="#top" className="lp-logo">ProdSync</a> : <Link to="/" className="lp-logo">ProdSync</Link>}
        <nav className="lp-nav" aria-label="Main"><NavLinks /></nav>
        <div className="lp-header-end">
          <button type="button" className="lp-icon" onClick={toggleTheme} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}>
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <StartButton className="lp-btn is-small">Get started</StartButton>
          <button type="button" className="lp-icon lp-menu" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {open ? <nav className="lp-drawer" aria-label="Mobile"><NavLinks onNavigate={() => setOpen(false)} /></nav> : null}
    </header>
  )
}

/** Header, closing scene and footer around a public page. */
export function LandingShell({ title, children }: { title: string; children: ReactNode }) {
  const { hash, pathname } = useLocation()
  const arrivedByLink = useNavigationType() !== 'POP'

  useEffect(() => { document.title = title }, [title])

  // Runs when the page opens: go to the linked section, or to the top. Back and forward keep the browser's position.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant' })
    else if (arrivedByLink) window.scrollTo({ top: 0, behavior: 'instant' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="lp">
        <Header />
        <main>
          {children}
          <section className="lp-close">
            <Art name="slate" />
            <div className="lp-wrap">
              <Reveal>
                <h2>Quiet on set. <em>Roll ProdSync.</em></h2>
                <p>The Go plan starts with a 14-day free trial.</p>
                <div className="lp-actions">
                  <StartButton>Get started<ArrowRight size={16} /></StartButton>
                  {pathname === '/contact' ? null : <Link to="/contact" className="lp-btn is-line">Talk to us</Link>}
                </div>
              </Reveal>
            </div>
          </section>
        </main>

        <footer className="lp-footer">
          <div className="lp-wrap">
            <span className="lp-logo">ProdSync</span>
            <nav aria-label="Footer">
              <NavLinks />
              <Link to="/contact">Contact</Link>
              <Link to="/privacy">Privacy</Link>
            </nav>
            <small>© 2026 ProdSync. All rights reserved.</small>
          </div>
          <FooterBranding />
        </footer>
      </div>
    </MotionConfig>
  )
}
