import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { LandingShell, Reveal } from '@/modules/landing/components/LandingShell'

const WAYS = [
  { label: 'Call', value: '+91 91760 11604', href: 'tel:+919176011604', note: 'For a quick question or a walkthrough of the app.' },
  { label: 'Write', value: <>dhruva@<wbr />tubelightmediaworks.com</>, href: 'mailto:dhruva@tubelightmediaworks.com', note: 'For accounts, pricing and onboarding your team.' },
]

const TOPICS = [
  { title: 'Your account', body: 'Sign-in, access for your crew, and moving a project between people.' },
  { title: 'Features', body: 'What each department screen does and how to set it up for your shoot.' },
  { title: 'Pricing', body: 'The Free plan, and Enterprise pricing for running more productions.' },
  { title: 'Onboarding', body: 'Importing your budget sheet and getting the unit on ProdSync.' },
]

export function ContactPage() {
  return (
    <LandingShell title="Contact ProdSync | Mission Control for Modern Production">
      <section className="lp-page">
        <div className="lp-wrap">
          <Reveal className="lp-head">
            <h1>Talk to <em>the team</em></h1>
            <p>ProdSync is made by Tubelight Mediaworks. Call or write, and a person who builds it will answer.</p>
          </Reveal>
          <Reveal>
            <ul className="lp-reach">
              {WAYS.map(way => (
                <li key={way.label}>
                  <a href={way.href}>
                    <small>{way.label}</small>
                    <b>{way.value}</b>
                    <span>{way.note}</span>
                    <ArrowUpRight size={22} strokeWidth={1.6} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Reveal className="lp-head is-tight">
            <h2>What we can <em>help with</em></h2>
            <p>Not sure which plan to pick? <Link to="/pricing">Compare the plans</Link> first.</p>
          </Reveal>
          <Reveal>
            <ul className="lp-caps">
              {TOPICS.map(topic => (
                <li key={topic.title}>
                  <h3>{topic.title}</h3>
                  <p>{topic.body}</p>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>
    </LandingShell>
  )
}
