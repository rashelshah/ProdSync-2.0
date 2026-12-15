import type { ReactNode } from 'react'
import { LandingShell, Reveal } from '@/modules/landing/components/LandingShell'

const LAST_UPDATED = '30 August 2026'

const CONTENTS = [
  ['introduction', 'Introduction'],
  ['information-collected', 'Information We Collect'],
  ['how-we-use', 'How We Use Your Information'],
  ['data-storage', 'Data Storage and Security'],
  ['cookies', 'Cookies and Local Storage'],
  ['third-party', 'Third-Party Services'],
  ['data-sharing', 'Data Sharing'],
  ['your-rights', 'Your Rights'],
  ['children', 'Children’s Privacy'],
  ['changes', 'Changes to This Policy'],
  ['contact-privacy', 'Contact'],
]

function PolicySection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{title}</h2>
      {children}
    </section>
  )
}

export function PrivacyPage() {
  return (
    <LandingShell title="Privacy Policy | ProdSync">
      <section className="lp-page">
        <div className="lp-wrap">
          <Reveal className="lp-head is-tight">
            <h1>Privacy <em>policy</em></h1>
            <p>How ProdSync handles your information. Last updated {LAST_UPDATED}.</p>
          </Reveal>

          <div className="lp-policy">
            <nav aria-label="On this page">
              <small>On this page</small>
              <ol>
                {CONTENTS.map(([id, title]) => <li key={id}><a href={`#${id}`}>{title}</a></li>)}
              </ol>
            </nav>

            <div>
              <p className="lp-policy-note">
                <strong>Note:</strong> ProdSync is a B2B SaaS platform for professional production teams.
                This policy describes how we handle information when you use ProdSync.
                Sections marked <em>[Requires Legal Review]</em> should be finalized with qualified legal counsel
                before publication as a binding policy.
              </p>

        <PolicySection id="introduction" title="1. Introduction">
          <p>
            ProdSync ("we", "our", or "us") is a production management platform developed by Tubelight Mediaworks.
            This Privacy Policy explains how we collect, use, and protect information when you access or use ProdSync
            at <a href="https://prodsync.in">prodsync.in</a>.
          </p>
          <p>
            By using ProdSync, you agree to the practices described in this policy.
            If you do not agree, please discontinue use of the platform.
          </p>
        </PolicySection>

        <PolicySection id="information-collected" title="2. Information We Collect">
          <p>We collect the following categories of information:</p>
          <ul>
            <li>
              <strong>Account information</strong> — name, email address,
              and credentials provided when you register or log in via Google OAuth or email/password.
            </li>
            <li>
              <strong>Production data</strong> — project information,
              crew details, scheduling data, expense records, logistics, and other production-related content
              that you or your team enter into ProdSync. This data belongs to you and your organization.
            </li>
            <li>
              <strong>Usage data</strong> — information about how you
              interact with the platform, including pages visited, features used, and actions taken. This is used
              to improve the product.
            </li>
            <li>
              <strong>Technical data</strong> — IP address, browser type,
              device information, and similar technical signals collected automatically when you access the platform.
            </li>
            <li>
              <strong>Uploaded files</strong> — files, documents, and images
              you upload to the platform (e.g., call sheets, location photos, expense receipts).
            </li>
          </ul>
        </PolicySection>

        <PolicySection id="how-we-use" title="3. How We Use Your Information">
          <ul>
            <li>To provide, operate, and maintain the ProdSync platform.</li>
            <li>To authenticate your account and manage access control within your production team.</li>
            <li>To process and display production data you and your team enter.</li>
            <li>To communicate with you about your account, product updates, or support requests.</li>
            <li>To analyze and improve ProdSync features and user experience.</li>
            <li>To detect and prevent fraud, abuse, or unauthorized access.</li>
          </ul>
          <p>
            We do not sell your personal data to third parties. We do not use your production data for
            advertising purposes.
          </p>
        </PolicySection>

        <PolicySection id="data-storage" title="4. Data Storage and Security">
          <p>
            ProdSync uses Supabase as its database and authentication backend. Your data is stored on
            Supabase-managed infrastructure. We apply reasonable technical and organizational measures
            to protect your data from unauthorized access, disclosure, or loss.
          </p>
          <p>
            Authentication is handled via Supabase Auth, supporting email/password and Google OAuth.
            User sessions and tokens are managed securely.
          </p>
          <p className="lp-policy-note">
            <em>[Requires Legal Review]</em> Specific data retention periods, backup policies, breach notification procedures,
            and infrastructure security certifications should be confirmed and documented here with qualified legal and technical guidance.
          </p>
        </PolicySection>

        <PolicySection id="cookies" title="5. Cookies and Local Storage">
          <p>
            ProdSync uses browser local storage and session storage to maintain your authentication state,
            theme preferences, and application settings. These are necessary for the platform to function correctly.
          </p>
          <p>
            We may use cookies for session management. We do not use advertising or tracking cookies.
            Third-party services integrated into the platform (see section 6) may set their own cookies
            according to their respective privacy policies.
          </p>
        </PolicySection>

        <PolicySection id="third-party" title="6. Third-Party Services">
          <p>ProdSync integrates with the following third-party services:</p>
          <ul>
            <li>
              <strong>Supabase</strong> — database, authentication,
              and file storage. Governed by <a href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer">Supabase's Privacy Policy</a>.
            </li>
            <li>
              <strong>Google OAuth</strong> — for sign-in with Google.
              Governed by <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google's Privacy Policy</a>.
            </li>
            <li>
              <strong>Mapbox</strong> — for location mapping features.
              Governed by <a href="https://www.mapbox.com/legal/privacy" target="_blank" rel="noopener noreferrer">Mapbox's Privacy Policy</a>.
            </li>
          </ul>
          <p>
            We are not responsible for the privacy practices of these third-party providers.
            We recommend reviewing their respective policies.
          </p>
        </PolicySection>

        <PolicySection id="data-sharing" title="7. Data Sharing">
          <p>
            We do not sell, rent, or share your personal data with unaffiliated third parties for their
            marketing purposes.
          </p>
          <p>
            We may share data in limited circumstances:
          </p>
          <ul>
            <li>With service providers who assist in operating the platform (e.g., Supabase).</li>
            <li>If required by law, court order, or valid legal process.</li>
            <li>To protect the rights, property, or safety of ProdSync, its users, or the public.</li>
          </ul>
        </PolicySection>

        <PolicySection id="your-rights" title="8. Your Rights">
          <p>
            You may have rights regarding your personal data depending on your jurisdiction. These may include
            the right to access, correct, or delete your personal data, and the right to withdraw consent
            where processing is based on consent.
          </p>
          <p>
            To exercise any of these rights, or if you have questions about your data, please contact us at:
          </p>
          <div className="lp-policy-card">
            <p><strong>Tubelight Mediaworks</strong></p>
            <p>Email: <a href="mailto:dhruva@tubelightmediaworks.com">dhruva@tubelightmediaworks.com</a></p>
            <p>Phone: <a href="tel:+919176011604">+91 91760 11604</a></p>
          </div>
          <p className="lp-policy-note">
            <em>[Requires Legal Review]</em> Specific regulatory compliance (GDPR, DPDPA, CCPA, etc.) and formal
            data subject request procedures should be confirmed with qualified legal counsel for your jurisdiction.
          </p>
        </PolicySection>

        <PolicySection id="children" title="9. Children's Privacy">
          <p>
            ProdSync is a professional B2B platform not intended for use by individuals under the age of 18.
            We do not knowingly collect personal data from minors. If you believe we have inadvertently
            collected such information, please contact us so we can remove it.
          </p>
        </PolicySection>

        <PolicySection id="changes" title="10. Changes to This Policy">
          <p>
            We may update this Privacy Policy from time to time. When we make material changes, we will
            update the "Last updated" date at the top of this page. We encourage you to review this policy
            periodically.
          </p>
          <p>
            Continued use of ProdSync after any changes constitutes your acceptance of the updated policy.
          </p>
        </PolicySection>

        <PolicySection id="contact-privacy" title="11. Contact">
          <p>
            For any questions about this Privacy Policy or how we handle your data, contact us:
          </p>
          <div className="lp-policy-card">
            <p><strong>Tubelight Mediaworks</strong></p>
            <p>Email: <a href="mailto:dhruva@tubelightmediaworks.com">dhruva@tubelightmediaworks.com</a></p>
            <p>Phone: <a href="tel:+919176011604">+91 91760 11604</a></p>
          </div>
        </PolicySection>
            </div>
          </div>
        </div>
      </section>
    </LandingShell>
  )
}
