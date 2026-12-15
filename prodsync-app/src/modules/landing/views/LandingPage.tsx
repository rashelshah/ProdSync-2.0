import { Suspense, lazy, useRef, useState, type ComponentType, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion, useInView, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react'
import { Aperture, ArrowRight, BadgeCheck, Truck, Users, Wallet, type LucideIcon } from 'lucide-react'
import { Art, ContactLinks, LandingShell, Plans, Reveal, StartButton } from '@/modules/landing/components/LandingShell'

// The demos are the app's real screens, so they load only when the reader gets near them.
const demoFrom = <Name extends string>(load: () => Promise<Record<Name, ComponentType>>) => (name: Name) =>
  lazy<ComponentType>(() => load().then(
    module => ({ default: module[name] }),
    () => ({ default: () => <p>This preview did not load. Refresh the page to try again.</p> }),
  ))
const demo = demoFrom(() => import('@/modules/landing/components/FeatureDemos'))
const departmentDemo = demoFrom(() => import('@/modules/landing/components/DepartmentDemos'))
const DashboardDemo = demo('DashboardDemo')

const FEATURES: { name: string; line: string; Icon: LucideIcon; title: ReactNode; body: string; points: string[]; Demo: ComponentType }[] = [
  {
    name: 'Crew and wages',
    line: 'Check-ins, overtime, batta',
    Icon: Users,
    title: <>Attendance that <em>knows where set is</em></>,
    body: 'Crew check in from their own phone, and only inside the radius you draw around the location. Hours, overtime and batta add up from there.',
    points: ['Optional selfie and daily PIN at check-in', 'Overtime at 1.5×, 2× or your own rate', 'Batta requests and settlements in one ledger'],
    Demo: demo('CrewDemo'),
  },
  {
    name: 'Transport',
    line: 'Live map and fuel checks',
    Icon: Truck,
    title: <>Every vehicle, <em>every litre</em></>,
    body: 'Follow the fleet live on the map. When a driver logs fuel, ProdSync reads the receipt and checks the litres against the kilometres.',
    points: ['Live GPS and full trip history', 'Duplicate receipts flagged automatically', 'Alerts when mileage does not add up'],
    Demo: demo('TransportDemo'),
  },
  {
    name: 'Approvals',
    line: 'From request to sign-off',
    Icon: BadgeCheck,
    title: <>Sign-offs that <em>don’t wait for wrap</em></>,
    body: 'A request goes to the department head, then to the executive producer. Everyone can see whose desk it is on.',
    points: ['Approve or deny from any phone', 'Filter by department and priority', 'Every decision kept in a history'],
    Demo: demo('ApprovalsDemo'),
  },
  {
    name: 'Camera and assets',
    line: 'Every item, scanned',
    Icon: Aperture,
    title: <>Know where <em>every lens is</em></>,
    body: 'Scan a QR code when gear leaves the van and again when it comes back. The movement log writes itself.',
    points: ['Damage and loss reports with evidence', 'Gear wishlists with estimated rates', 'On-set requests routed to the DOP'],
    Demo: demo('CameraDemo'),
  },
  {
    name: 'Budget',
    line: 'Planned against spent',
    Icon: Wallet,
    title: <>See what’s spent, <em>and what’s coming</em></>,
    body: 'Planned, spent and awaiting approval for each department, side by side. Start from the budget sheet you already have.',
    points: ['Import from Excel or CSV', 'Planned against actual, week by week', 'Export as PDF, CSV or Excel'],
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

/**
 * Tab state, arrow keys and scrolling the panel fully into view. The tabs also move on by themselves every `dwell` ms:
 * a CSS progress line fills on the active tab and its end advances, so pausing the line (off screen, pointer or focus
 * inside) pauses the timer too. Picking a tab yourself stops it for good, and reduced motion turns it off.
 */
function useTabs(count: number, dwell: number) {
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const inView = useInView(root, { amount: 0.35 })
  const [held, setHeld] = useState({ pointer: false, focus: false })
  const [stopped, setStopped] = useState(false)
  const auto = !useReducedMotion() && !stopped

  function select(index: number, focus = false) {
    setStopped(true)
    show(index, true, focus)
  }

  function show(index: number, scrollPage: boolean, focus = false) {
    setActive(index)
    if (!scrollPage) {
      const bar = tabs.current
      const tab = bar?.children[index] as HTMLElement | undefined
      if (bar && tab && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
      return
    }
    // Stacked on a phone the panel is taller than the screen, so line up its top; otherwise move only if it is cut off.
    const tall = (root.current?.offsetHeight ?? 0) > window.innerHeight - 90
    root.current?.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'smooth' })
    const bar = tabs.current
    const tab = bar?.children[index] as HTMLElement | undefined
    if (!bar || !tab) return
    bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
    if (focus) tab.focus({ preventScroll: true })
  }

  const rootProps = {
    'data-auto': auto || undefined,
    'data-paused': (auto && (!inView || held.pointer || held.focus)) || undefined,
    style: { '--dwell': `${dwell}ms` } as CSSProperties,
    onPointerEnter: (event: PointerEvent) => { if (event.pointerType === 'mouse') setHeld(h => ({ ...h, pointer: true })) },
    onPointerLeave: () => setHeld(h => ({ ...h, pointer: false })),
    // a tap or click anywhere in the section (a tab, or inside a demo) means they're using it: stop moving on
    onPointerDown: () => setStopped(true),
    onFocus: () => setHeld(h => ({ ...h, focus: true })),
    onBlur: (event: FocusEvent) => { if (!root.current?.contains(event.relatedTarget as Node | null)) setHeld(h => ({ ...h, focus: false })) },
  }
  // The progress line inside the active tab; when it fills, the next tab opens.
  const dwellLine = <span className="lp-dwell" aria-hidden="true" onAnimationEnd={() => show((active + 1) % count, false)} />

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
  return { active, root, tabs, onKeyDown, tabProps, panelProps, rootProps, dwellLine }
}

/** One panel, five tabs. Panels share a grid cell so the height never jumps and each demo keeps its state. */
function Features() {
  const { active, root, tabs, onKeyDown, tabProps, panelProps, rootProps, dwellLine } = useTabs(FEATURES.length, 8000)

  return (
    <div ref={root} id="features" className="lp-features" {...rootProps}>
      <div ref={tabs} className="lp-switch" role="tablist" aria-label="Features" onKeyDown={onKeyDown}>
        {FEATURES.map((feature, index) => (
          <button key={feature.name} {...tabProps('feature', index)}>
            <i><feature.Icon size={17} strokeWidth={1.75} aria-hidden="true" /></i>
            <span><b>{feature.name}</b><small><span>{feature.line}</span></small></span>
            {index === active ? dwellLine : null}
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
            <div className="lp-stage"><AppWindow Demo={feature.Demo} on={index === active} /></div>
          </article>
        ))}
      </div>
    </div>
  )
}

/** Every other department: names on one side, its real screen on the other. */
function Departments() {
  const { active, root, tabs, onKeyDown, tabProps, panelProps, rootProps, dwellLine } = useTabs(DEPARTMENTS.length, 6000)
  return (
    <div ref={root} className="lp-depts" {...rootProps}>
      <div ref={tabs} className="lp-dept-list" role="tablist" aria-label="Departments" onKeyDown={onKeyDown}>
        {DEPARTMENTS.map(([name, about], index) => (
          <button key={name} {...tabProps('department', index)}>
            <b>{name}</b>
            <span><span>{about}</span></span>
            {index === active ? dwellLine : null}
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

export function LandingPage() {
  const hero = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] })
  const artY = useTransform(scrollYProgress, [0, 1], ['0%', '14%'])
  const copyY = useTransform(scrollYProgress, [0, 1], ['0%', '-18%'])

  return (
    <LandingShell title="ProdSync — Production Management Platform">
      <section ref={hero} className="lp-hero">
        <motion.div className="lp-hero-art" style={{ y: artY }}><Art name="hero" eager /></motion.div>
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
          <Reveal className="lp-head is-tight">
            <h2>Start free, <em>grow when you need to</em></h2>
            <p>Every department on both plans. Free covers 2 projects; Enterprise is for production houses running more. <Link to="/pricing">Compare plans</Link></p>
          </Reveal>
          <Reveal><Plans /></Reveal>
        </div>
      </section>

      <section id="about" className="lp-section">
        <div className="lp-wrap lp-about">
          <Reveal><Art name="chairCrop" /></Reveal>
          <Reveal>
            <h2>Made for the people <em>behind the camera</em></h2>
            <p>ProdSync is built by Tubelight Mediaworks to keep production teams connected and informed, from the first plan to the final report.</p>
            <ContactLinks />
            <Link to="/about" className="lp-btn is-line">More about ProdSync<ArrowRight size={16} /></Link>
          </Reveal>
        </div>
      </section>
    </LandingShell>
  )
}
