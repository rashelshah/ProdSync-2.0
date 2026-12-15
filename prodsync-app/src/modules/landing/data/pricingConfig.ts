export interface PricingPlan {
  id: 'free' | 'enterprise'
  name: string
  tagline: string
  /** The two big figures on the card: [value, what it counts]. */
  stats: [value: string, label: string][]
  note: string
  recommendedLabel?: string
  ctaText: string
  /** Where the button goes; the sign-up page when left out. */
  ctaHref?: string
  benefits: string[]
}

export interface FeatureCategory {
  category: string
  features: Array<{ name: string } & Record<PricingPlan['id'], string | boolean>>
}

export interface PricingFaq {
  question: string
  answer: string
}

/** The Free limit is enforced by the server (FREE_PROJECT_LIMIT in backend projects.routes.ts); keep the two in step. */
export const PRICING_PLANS: PricingPlan[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Everything ProdSync does, for your first productions.',
    stats: [['2', 'projects, created or joined'], ['₹0', 'forever']],
    note: 'No card needed',
    recommendedLabel: 'Start here',
    ctaText: 'Start for free',
    benefits: [
      'Be in up to 2 projects, ones you create or join',
      'Every department module included',
      'Invite your whole crew, with no seat limit',
      'Delete a finished project to free up a slot',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'For production houses running many shoots at once.',
    stats: [['∞', 'projects, created or joined'], ['Ask', 'about pricing']],
    note: 'Priced for your team',
    ctaText: 'Contact us',
    ctaHref: '/contact',
    benefits: [
      'As many projects as you run',
      'Every department module included',
      'Help importing your budgets and setting up the team',
      'Pricing worked out with you',
    ],
  },
]

export const FEATURE_COMPARISON: FeatureCategory[] = [
  {
    category: 'Capacity',
    features: [
      { name: 'Projects, created or joined', free: '2', enterprise: 'No limit' },
      { name: 'Crew in each project', free: 'No limit', enterprise: 'No limit' },
      { name: 'Price', free: 'Free', enterprise: 'Contact us' },
    ],
  },
  {
    category: 'Every department',
    features: [
      { name: 'Crew attendance, wages and geofencing', free: true, enterprise: true },
      { name: 'Transport and live fleet tracking', free: true, enterprise: true },
      { name: 'Camera and asset check-in', free: true, enterprise: true },
      { name: 'Art, props and expenses', free: true, enterprise: true },
      { name: 'Actors, wardrobe, stays and catering', free: true, enterprise: true },
      { name: 'Budgets, approvals and reports', free: true, enterprise: true },
    ],
  },
  {
    category: 'Working with us',
    features: [
      { name: 'Help importing your budgets', free: false, enterprise: true },
      { name: 'Help setting up your team', free: false, enterprise: true },
    ],
  },
]

export const PRICING_FAQS: PricingFaq[] = [
  {
    question: 'What is ProdSync?',
    answer: 'ProdSync is a production management platform that helps film production teams organize planning, departments, crew, expenses, logistics, approvals and reporting in one place.',
  },
  {
    question: 'What does the Free plan include?',
    answer: 'Every department and feature, in up to 2 projects at a time, and as many crew in each as you need. It stays free, with no trial period and no card.',
  },
  {
    question: 'What happens when I reach 2 projects?',
    answer: 'Creating and joining projects both lock. Delete a project you own, or ask a producer to remove you from one, to free up a slot. Or contact us about Enterprise.',
  },
  {
    question: 'Do projects I join count towards the limit?',
    answer: "Yes. Every project you're in counts, whether you created it or joined it as crew.",
  },
  {
    question: 'How much does Enterprise cost?',
    answer: "It depends on how many productions you run and the help you need setting up. Call or write to us and we'll work it out with you.",
  },
  {
    question: 'Can I move to Enterprise later?',
    answer: 'Yes. Your projects and data stay as they are; we lift the limit on your account.',
  },
]
