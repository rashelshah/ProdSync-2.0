import { Suspense, lazy, useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MotionConfig, motion, useInView, useScroll, useTransform, type MotionValue } from 'motion/react'
import { Aperture, ArrowRight, BadgeCheck, Menu, Moon, Sun, Truck, Users, Wallet, X, type LucideIcon } from 'lucide-react'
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

// The demos are the app's real screens, so they load only when the reader gets near them.
const demoFrom = <Name extends string>(load: () => Promise<Record<Name, ComponentType>>) => (name: Name) =>
  lazy<ComponentType>(() => load().then(
    module => ({ default: module[name] }),
    () => ({ default: () => <p>This preview did not load. Refresh the page to try again.</p> }),
  ))
const demo = demoFrom(() => import('@/modules/landing/components/FeatureDemos'))
const departmentDemo = demoFrom(() => import('@/modules/landing/components/DepartmentDemos'))
const DashboardDemo = demo('DashboardDemo')

const FEATURES: { name: string; line: string; Icon: LucideIcon; title: ReactNode; body: string; points: string[]; stage: 'orange' | 'ink' | 'peach'; Demo: ComponentType }[] = [
  {
    name: 'Crew and wages',
    line: 'Check-ins, overtime, batta',
    Icon: Users,
    title: <>Attendance that <em>knows where set is</em></>,
    body: 'Crew check in from their own phone, and only inside the radius you draw around the location. Hours, overtime and batta add up from there.',
    points: ['Optional selfie and daily PIN at check-in', 'Overtime at 1.5×, 2× or your own rate', 'Batta requests and settlements in one ledger'],
    stage: 'orange',
    Demo: demo('CrewDemo'),
  },
  {
    name: 'Transport',
    line: 'Live map and fuel checks',
    Icon: Truck,
    title: <>Every vehicle, <em>every litre</em></>,
    body: 'Follow the fleet live on the map. When a driver logs fuel, ProdSync reads the receipt and checks the litres against the kilometres.',
    points: ['Live GPS and full trip history', 'Duplicate receipts flagged automatically', 'Alerts when mileage does not add up'],
    stage: 'ink',
    Demo: demo('TransportDemo'),
  },
  {
    name: 'Approvals',
    line: 'From request to sign-off',
    Icon: BadgeCheck,
    title: <>Sign-offs that <em>don’t wait for wrap</em></>,
    body: 'A request goes to the department head, then to the executive producer. Everyone can see whose desk it is on.',
    points: ['Approve or deny from any phone', 'Filter by department and priority', 'Every decision kept in a history'],
    stage: 'peach',
    Demo: demo('ApprovalsDemo'),
  },
  {
    name: 'Camera and assets',
    line: 'Every item, scanned',
    Icon: Aperture,
    title: <>Know where <em>every lens is</em></>,
    body: 'Scan a QR code when gear leaves the van and again when it comes back. The movement log writes itself.',
    points: ['Damage and loss reports with evidence', 'Gear wishlists with estimated rates', 'On-set requests routed to the DOP'],
    stage: 'orange',
    Demo: demo('CameraDemo'),
  },
  {
    name: 'Budget',
    line: 'Planned against spent',
    Icon: Wallet,
    title: <>See what’s spent, <em>and what’s coming</em></>,
    body: 'Planned, spent and awaiting approval for each department, side by side. Start from the budget sheet you already have.',
    points: ['Import from Excel or CSV', 'Planned against actual, week by week', 'Export as PDF, CSV or Excel'],
    stage: 'ink',
    Demo: demo('BudgetDemo'),
  },
]

const DEPARTMENTS: [name: string, about: string, Demo: ComponentType][] = [
  ['Cast and call sheets', 'Daily call sheets for actors and junior artists, with look tests, shifts and batta in the same place.', departmentDemo('CastDemo')],
  ['Art and props', 'Set builds, petty cash and every prop from sourced to returned. Receipts are read and matched for you.', departmentDemo('ArtDemo')],
  ['Wardrobe and makeup', 'Continuity photos by scene, costume inventory, laundry batches and a safe log for jewellery.', departmentDemo('WardrobeDemo')],
  ['Locations and permits', 'Recce photos, documents and permits for each place, plus the nearest hospital, police station and fuel.', departmentDemo('LocationsDemo')],
  ['Stays and pickups', 'Room allocations and partner hotels, with pickups that go straight to a driver.', departmentDemo('StaysDemo')],
  ['Catering', 'Forecast plates from the call sheet, log what was served, and see the waste and the cost per head.', departmentDemo('CateringDemo')],
  ['Reports', 'Spend, attendance and settlements across the project, ready to send as PDF, CSV or Excel.', departmentDemo('ReportsDemo')],
]

const STEPS = [
  { title: 'Create the project', body: 'Set the dates, phase and currency, then import your budget from Excel or CSV.' },
  { title: 'Bring in the unit', body: 'Share a project code or link. People ask to join with a department and role, and you approve them.' },
  { title: 'Roll', body: 'Each person sees the screens their role needs, on a phone at set or a laptop in the office.' },
]

const STATEMENT = 'The budget lives in a spreadsheet. Call times live in a group chat. Petrol bills live in a glovebox.'.split(' ')
const ANSWER = 'ProdSync puts the whole unit on the same page.'.split(' ')

function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  )
}

function Word({ progress, range, children }: { progress: MotionValue<number>; range: [number, number]; children: string }) {
  const opacity = useTransform(progress, range, [0.16, 1])
  return <motion.span style={{ opacity }}>{children} </motion.span>
}

/** Words ink in as the reader scrolls past. */
function Statement() {
  const ref = useRef<HTMLParagraphElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.45'] })
  const total = STATEMENT.length + ANSWER.length
  const range = (index: number): [number, number] => [index / total, (index + 1) / total]
  return (
    <section className="lp-statement">
      <p ref={ref}>
        {STATEMENT.map((word, i) => <Word key={i} progress={scrollYProgress} range={range(i)}>{word}</Word>)}
        <em>{ANSWER.map((word, i) => <Word key={i} progress={scrollYProgress} range={range(STATEMENT.length + i)}>{word}</Word>)}</em>
      </p>
    </section>
  )
}

/** The app in a fixed-size window. Mounts on first view and then stays, so a demo keeps its state. */
function AppWindow({ Demo, on = true }: { Demo: ComponentType; on?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const near = useInView(ref, { once: true, margin: '500px 0px' })
  const [opened, setOpened] = useState(false)
  if (near && on && !opened) setOpened(true)
  return <div ref={ref} className="lp-app settings-scrollbar">{opened ? <Suspense><Demo /></Suspense> : null}</div>
}

/** Tab state, arrow keys and scrolling the panel fully into view. */
function useTabs(count: number) {
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)

  function select(index: number, focus = false) {
    setActive(index)
    // Stacked on a phone the panel is taller than the screen, so line up its top; otherwise move only if it is cut off.
    const tall = (root.current?.offsetHeight ?? 0) > window.innerHeight - 90
    root.current?.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'smooth' })
    const bar = tabs.current
    const tab = bar?.children[index] as HTMLElement | undefined
    if (!bar || !tab) return
    bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
    if (focus) tab.focus({ preventScroll: true })
  }

  function onKeyDown(event: KeyboardEvent) {
    const last = count - 1
    const next = active === last ? 0 : active + 1
    const previous = active === 0 ? last : active - 1
    const target = { ArrowRight: next, ArrowDown: next, ArrowLeft: previous, ArrowUp: previous, Home: 0, End: last }[event.key]
    if (target === undefined) return
    event.preventDefault()
    select(target, true)
  }

  const tabProps = (group: string, index: number) => ({
    type: 'button' as const, role: 'tab', id: `${group}-tab-${index}`, 'aria-controls': `${group}-panel-${index}`,
    'aria-selected': index === active, tabIndex: index === active ? 0 : -1, onClick: () => select(index),
  })
  const panelProps = (group: string, index: number) => ({
    role: 'tabpanel', id: `${group}-panel-${index}`, 'aria-labelledby': `${group}-tab-${index}`,
    'data-on': index === active || undefined, inert: index !== active,
  })
  return { active, root, tabs, onKeyDown, tabProps, panelProps }
}

/** One panel, five tabs. Panels share a grid cell so the height never jumps and each demo keeps its state. */
function Features() {
  const { active, root, tabs, onKeyDown, tabProps, panelProps } = useTabs(FEATURES.length)

  return (
    <div ref={root} id="features" className="lp-features">
      <div ref={tabs} className="lp-switch" role="tablist" aria-label="Features" onKeyDown={onKeyDown}>
        {FEATURES.map((feature, index) => (
          <button key={feature.name} {...tabProps('feature', index)}>
            <i><feature.Icon size={17} strokeWidth={1.75} aria-hidden="true" /></i>
            <span><b>{feature.name}</b><small><span>{feature.line}</span></small></span>
          </button>
        ))}
      </div>
      <div className="lp-sheets">
        {FEATURES.map((feature, index) => (
          <article key={feature.name} className="lp-sheet" {...panelProps('feature', index)}>
            <div className="lp-sheet-copy">
              <h3>{feature.title}</h3>
              <p>{feature.body}</p>
              <ul>{feature.points.map(point => <li key={point}>{point}</li>)}</ul>
            </div>
            <div className="lp-stage" data-stage={feature.stage}><AppWindow Demo={feature.Demo} on={index === active} /></div>
          </article>
        ))}
      </div>
    </div>
  )
}

/** Every other department: names on one side, its real screen on the other. */
function Departments() {
  const { active, root, tabs, onKeyDown, tabProps, panelProps } = useTabs(DEPARTMENTS.length)
  return (
    <div ref={root} className="lp-depts">
      <div ref={tabs} className="lp-dept-list" role="tablist" aria-label="Departments" onKeyDown={onKeyDown}>
        {DEPARTMENTS.map(([name, about], index) => (
          <button key={name} {...tabProps('department', index)}>
            <b>{name}</b>
            <span><span>{about}</span></span>
          </button>
        ))}
      </div>
      <div className="lp-dept-panels">
        {DEPARTMENTS.map(([name, about, Demo], index) => (
          <div key={name} {...panelProps('department', index)}>
            <AppWindow Demo={Demo} on={index === active} />
            <p>{about}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

/** White on black for the dark theme, black on white for the light one. */
const ART = {
  dark: { hero: heroDark, phone: heroPhoneDark, slate: slateDark },
  light: { hero: heroLight, phone: heroPhoneLight, slate: slateLight },
}

/** Wide artwork for desktop. Phones get `phone`, or an empty pixel so they never download the wide one. */
function Art({ src, phone = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', eager }: { src: string; phone?: string; eager?: boolean }) {
  return (
    <picture>
      <source media={phone.startsWith('data:') ? '(min-width: 900px)' : '(min-width: 600px)'} srcSet={src} />
      <img src={phone} alt="" fetchPriority={eager ? 'high' : undefined} loading={eager ? undefined : 'lazy'} />
    </picture>
  )
}

function StartButton({ children, className = 'lp-btn' }: { children: ReactNode; className?: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" className={className} onClick={() => navigate('/auth')}>
      {children}
    </button>
  )
}

const NAV = [
  { label: 'Features', href: '#features' },
  { label: 'Departments', href: '#modules' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'About', href: '#about' },
]

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return NAV.map(({ label, href }) =>
    href.startsWith('/')
      ? <Link key={label} to={href} onClick={onNavigate}>{label}</Link>
      : <a key={label} href={href} onClick={onNavigate}>{label}</a>,
  )
}

function Header() {
  const { theme, toggleTheme } = useTheme()
  const [solid, setSolid] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header className="lp-header" data-solid={solid || open || undefined}>
      <div className="lp-wrap">
        <a href="#top" className="lp-logo">ProdSync</a>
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

export function LandingPage() {
  const art = ART[useTheme().theme]
  const hero = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] })
  const artY = useTransform(scrollYProgress, [0, 1], ['0%', '14%'])
  const copyY = useTransform(scrollYProgress, [0, 1], ['0%', '-18%'])

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="lp">
        <Header />

        <main>
          <section ref={hero} className="lp-hero">
            <motion.div className="lp-hero-art" style={{ y: artY }}><Art src={art.hero} phone={art.phone} eager /></motion.div>
            <motion.div className="lp-wrap" style={{ y: copyY }}>
              <h1>
                <span><span>Run the whole</span></span>
                <span><span>shoot from</span></span>
                <span><span><em>one place</em></span></span>
              </h1>
              <p>Crew, vehicles, gear, budgets and approvals for film productions, live on every phone in the unit.</p>
              <div className="lp-actions">
                <StartButton>Get started<ArrowRight size={16} /></StartButton>
                <a href="#preview" className="lp-btn is-line">See the app</a>
              </div>
            </motion.div>
          </section>

          <section id="preview" className="lp-section lp-preview">
            <div className="lp-wrap">
              <Reveal className="lp-head is-tight">
                <h2>The whole shoot, <em>on one screen</em></h2>
                <p>This is the dashboard your producer opens every morning, with a sample production in it.</p>
              </Reveal>
              <Reveal><AppWindow Demo={DashboardDemo} /></Reveal>
            </div>
          </section>

          <Statement />

          <section className="lp-section">
            <div className="lp-wrap">
              <Reveal className="lp-head is-tight">
                <h2>Don’t take our word, <em>try it</em></h2>
                <p>These are the real screens on sample data. Nothing you click is saved.</p>
              </Reveal>
              <Reveal><Features /></Reveal>
            </div>
          </section>

          <section id="modules" className="lp-section">
            <div className="lp-wrap">
              <Reveal className="lp-head is-tight">
                <h2>The rest of the unit, <em>covered</em></h2>
                <p>Every department gets its own workspace, and they all feed the same project.</p>
              </Reveal>
              <Reveal>
                <Departments />
              </Reveal>
            </div>
          </section>

          <section className="lp-section">
            <div className="lp-wrap">
              <Reveal className="lp-head"><h2>From budget sheet <em>to first call</em></h2></Reveal>
              <ol className="lp-steps">
                {STEPS.map((step, index) => (
                  <li key={step.title}>
                    <Reveal>
                      <b>{index + 1}</b>
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section id="pricing" className="lp-section">
            <div className="lp-wrap">
              <Reveal className="lp-head">
                <h2>Plans sized <em>to the production</em></h2>
                <p>Pick by how many projects you run and how many departments each one needs.</p>
              </Reveal>
              <Reveal>
                <ul className="lp-plans">
                  {PRICING_PLANS.map(plan => (
                    <li key={plan.id}>
                      <Link to="/pricing">
                        <strong>{plan.name}</strong>
                        <span>{plan.tagline}</span>
                        <b>{plan.projectLimit} projects</b>
                        <b>{plan.departmentLimit} departments each</b>
                        <ArrowRight size={18} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Reveal>
            </div>
          </section>

          <section id="about" className="lp-section">
            <div className="lp-wrap lp-about">
              <Reveal>
                <h2>Made for the people <em>behind the camera</em></h2>
              </Reveal>
              <Reveal>
                <p>ProdSync is built by Tubelight Mediaworks to keep production teams connected and informed, from the first plan to the final report.</p>
                <p>
                  <a href="tel:+919176011604">+91 91760 11604</a>
                  <a href="mailto:dhruva@tubelightmediaworks.com">dhruva@tubelightmediaworks.com</a>
                </p>
              </Reveal>
            </div>
          </section>

          <section className="lp-close">
            <Art src={art.slate} />
            <div className="lp-wrap">
              <Reveal>
                <h2>Quiet on set. <em>Roll ProdSync.</em></h2>
                <p>The Go plan starts with a 14-day free trial.</p>
                <div className="lp-actions">
                  <StartButton>Get started<ArrowRight size={16} /></StartButton>
                  <Link to="/contact" className="lp-btn is-line">Talk to us</Link>
                </div>
              </Reveal>
            </div>
          </section>
        </main>

        <footer className="lp-footer">
          <div className="lp-wrap">
            <span className="lp-logo">ProdSync</span>
            <nav aria-label="Footer">
              <a href="#features">Features</a>
              <a href="#modules">Departments</a>
              <Link to="/pricing">Pricing</Link>
              <Link to="/about">About</Link>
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
