import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, Camera, Clapperboard, FileBarChart2, Hotel, LayoutDashboard, MapPin, Shirt, Truck, Users, UtensilsCrossed, Wallet } from 'lucide-react'
import { Art, ContactLinks, LandingShell, Reveal, StartButton } from '@/modules/landing/components/LandingShell'

const CAPABILITIES = [
  { Icon: LayoutDashboard, label: 'Projects', desc: 'Phases, milestones and planning for each production.' },
  { Icon: Users, label: 'Crew', desc: 'Schedules and crew members across all departments.' },
  { Icon: Clapperboard, label: 'Cast', desc: 'Schedules, call times and logistics for actors.' },
  { Icon: Wallet, label: 'Budgets and expenses', desc: 'Department budgets, expenses and daily wages.' },
  { Icon: MapPin, label: 'Locations', desc: 'Shooting locations with maps, permits and logistics.' },
  { Icon: Truck, label: 'Transport', desc: 'Vehicles, drivers and transport for crew and cast.' },
  { Icon: UtensilsCrossed, label: 'Catering', desc: 'Meal schedules and food costs per department.' },
  { Icon: Hotel, label: 'Stays and travel', desc: 'Hotel bookings and travel for the production.' },
  { Icon: Camera, label: 'Camera and assets', desc: 'Cameras, equipment, props and production assets.' },
  { Icon: Shirt, label: 'Wardrobe and makeup', desc: 'Wardrobe and makeup plans for cast and crew.' },
  { Icon: BadgeCheck, label: 'Approvals', desc: 'Sign-off on budgets, changes and decisions.' },
  { Icon: FileBarChart2, label: 'Reports', desc: 'Production activity and expenses, ready to export.' },
]

export function AboutPage() {
  return (
    <LandingShell title="About ProdSync | Mission Control for Modern Production">
      <section className="lp-hero">
        <div className="lp-hero-art"><Art name="chair" eager /></div>
        <div className="lp-wrap">
          <h1>
            <span><span>Mission control</span></span>
            <span><span>for modern</span></span>
            <span><span><em>production</em></span></span>
          </h1>
          <p>ProdSync is production management built for film and media teams, from pre-production to final wrap.</p>
          <div className="lp-actions">
            <StartButton>Get started<ArrowRight size={16} /></StartButton>
            <Link to="/pricing" className="lp-btn is-line">See pricing</Link>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Reveal className="lp-head is-tight">
            <h2>One platform, <em>every department</em></h2>
            <p>It replaces scattered spreadsheets, email threads and disconnected tools, so producers, managers and department heads see the same production.</p>
          </Reveal>
          <Reveal>
            <ul className="lp-caps">
              {CAPABILITIES.map(({ Icon, label, desc }) => (
                <li key={label}>
                  <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
                  <h3>{label}</h3>
                  <p>{desc}</p>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Reveal className="lp-head">
            <h2>Made by <em>Tubelight Mediaworks</em></h2>
            <div>
              <p>Call or write to the team that builds ProdSync.</p>
              <ContactLinks />
            </div>
          </Reveal>
        </div>
      </section>
    </LandingShell>
  )
}
