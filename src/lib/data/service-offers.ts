export const SERVICE_OFFERS = [
	{
		slug: 'ai-receptionist',
		title: 'AI receptionists',
		headline: 'Capture inquiries even when you cannot answer.',
		description:
			'Explore AI receptionists for small businesses in Michiana and beyond, with clear call-routing rules and a human fallback.',
		intro:
			'When you are on a job, helping a customer, or closed for the day, a ringing phone can interrupt work or become a missed opportunity. I can help assess and implement a call-handling system around your actual business.',
		outcomes: [
			'Capture caller details and the reason for the call.',
			'Answer approved routine questions and route exceptions to a person.',
			'Send call summaries or connect to scheduling tools where supported.'
		],
		pilot:
			'Start with one after-hours or overflow workflow. We will review your phone system, escalation rules, privacy requirements and provider costs before agreeing to a pilot.',
		boundary:
			'Not an emergency dispatch service. No promise of perfect transcription, uninterrupted availability or bookings that your systems cannot support.',
		question: 'How do calls reach you today, and what happens when nobody answers?'
	},
	{
		slug: 'automation',
		title: 'Business automation',
		headline: 'Spend less time moving information between tools.',
		description:
			'Workflow automation and systems integration for small businesses in Michiana and beyond that need fewer manual handoffs.',
		intro:
			'If you copy information between spreadsheets, email, calendars or other business tools, there may be a simpler way. I start by finding the bottleneck, not by selling a particular platform.',
		outcomes: [
			'Connect intake forms, calendars, customer records and other existing tools.',
			'Reduce repeated data entry, reminders and manual reporting.',
			'Make failed handoffs visible so a person can intervene.'
		],
		pilot:
			'Choose one repetitive workflow. We will map the current process, check integration access, define a testable result and agree on a scoped implementation.',
		boundary:
			'Integrations depend on the tools you use and their permissions. I will not promise a fully automated workflow before verifying feasibility.',
		question: 'Which repetitive task takes up time each week, and which tools are involved?'
	},
	{
		slug: 'web-development',
		title: 'Business web development',
		headline: 'Turn your website into a useful business tool.',
		description:
			'Custom websites, lead intake and practical improvements for small businesses in Michiana and beyond.',
		intro:
			'A business website should help customers understand what you do and contact you without friction. I can build a new site or improve an existing one around the work it needs to support.',
		outcomes: [
			'Create accessible, responsive pages that explain your services.',
			'Improve contact forms, lead intake, navigation and discoverability.',
			'Connect the website to existing business tools when useful.'
		],
		pilot:
			'Start with a review of your current website or requirements and one agreed improvement or small website scope.',
		boundary:
			'Scope, content ownership, ongoing costs and maintenance are agreed before development. No guaranteed search rankings or conversion figures.',
		question: 'What does your current website need to do better?'
	}
] as const;

export type ServiceOffer = (typeof SERVICE_OFFERS)[number];

export function getServiceOffer(slug: string | null | undefined): ServiceOffer | undefined {
	return SERVICE_OFFERS.find((offer) => offer.slug === slug);
}

export const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'] as const;
export type CampaignKey = (typeof CAMPAIGN_KEYS)[number];
export type Campaign = Partial<Record<CampaignKey, string>>;

/** Only short, non-personal campaign labels; no arbitrary URLs or tracking IDs. */
export function readCampaign(read: (key: CampaignKey) => unknown): Campaign {
	const result: Campaign = {};
	for (const key of CAMPAIGN_KEYS) {
		const value = read(key);
		if (typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value)) {
			result[key] = value;
		}
	}
	return result;
}

export function serviceContactHref(service: ServiceOffer, search: URLSearchParams): string {
	const params = new URLSearchParams({ intent: 'consult', service: service.slug });
	for (const [key, value] of Object.entries(readCampaign((key) => search.get(key)))) {
		params.set(key, value);
	}
	return `/contact?${params}`;
}
