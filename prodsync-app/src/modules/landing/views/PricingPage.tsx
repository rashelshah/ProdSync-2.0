import { Fragment } from 'react'
import { Check, Plus } from 'lucide-react'
import { LandingShell, Plans, Reveal } from '@/modules/landing/components/LandingShell'
import { FEATURE_COMPARISON, PRICING_FAQS, PRICING_PLANS } from '@/modules/landing/data/pricingConfig'

function Included({ value }: { value: string | boolean }) {
  if (typeof value === 'string') return value
  return value ? <Check size={17} role="img" aria-label="Included" /> : <span role="img" aria-label="Not included">—</span>
}

export function PricingPage() {
  return (
    <LandingShell title="ProdSync Pricing | Mission Control for Modern Production">
      <section className="lp-page">
        <div className="lp-wrap">
          <Reveal className="lp-head is-tight">
            <h1>A plan for <em>every size of shoot</em></h1>
            <p>Pick by how many projects you run. On every plan, you choose the departments each project uses.</p>
          </Reveal>
          <Reveal><Plans full /></Reveal>

          <details className="lp-fold lp-compare">
            <summary>Compare every feature<Plus size={20} aria-hidden="true" /></summary>
            <div>
              <table>
                <thead>
                  <tr><th scope="col">Feature</th>{PRICING_PLANS.map(plan => <th key={plan.id} scope="col">{plan.name}</th>)}</tr>
                </thead>
                <tbody>
                  {FEATURE_COMPARISON.map(group => (
                    <Fragment key={group.category}>
                      <tr><th scope="colgroup" colSpan={4}>{group.category}</th></tr>
                      {group.features.map(feature => (
                        <tr key={feature.name}>
                          <th scope="row">{feature.name}</th>
                          <td><Included value={feature.go} /></td>
                          <td><Included value={feature.pro} /></td>
                          <td><Included value={feature.proPlus} /></td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap lp-faq">
          <Reveal><h2>Before you <em>call action</em></h2></Reveal>
          <Reveal>
            {PRICING_FAQS.map((faq, index) => (
              <details key={faq.question} name="faq" className="lp-fold" open={index === 0}>
                <summary>{faq.question}<Plus size={18} aria-hidden="true" /></summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </Reveal>
        </div>
      </section>
    </LandingShell>
  )
}
