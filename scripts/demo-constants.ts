/** Fictional identifiers shared by the demo document generator, seed script and E2E tests. */
export const DEMO = {
  companyName: 'Northwind Labs Private Limited',
  companyDomain: 'northwindlabs.example',
  legitReference: 'OFR-NWL2026A1',
  imageReference: 'OFR-NWL2026B2',
} as const;

export const DEMO_ACCOUNTS = {
  aarav: { email: 'aarav.mehta@demo.offertrust.example', name: 'Aarav Mehta', role: 'candidate' },
  isha: { email: 'isha.nair@demo.offertrust.example', name: 'Isha Nair', role: 'candidate' },
  rohan: { email: `rohan.gupta@${DEMO.companyDomain}`, name: 'Rohan Gupta', role: 'company_admin' },
  meera: { email: 'meera.joshi@fabrikam.example', name: 'Meera Joshi', role: 'company_admin' },
  vikram: { email: 'vikram.desai@contoso-retail.example', name: 'Vikram Desai', role: 'company_admin' },
  sana: { email: 'sana.qureshi@fabrikam.example', name: 'Sana Qureshi', role: 'hr' },
  anita: { email: 'anita.rao@moderation.offertrust.example', name: 'Anita Rao', role: 'moderator' },
  daniel: { email: 'daniel.fernandes@moderation.offertrust.example', name: 'Daniel Fernandes', role: 'moderator' },
} as const satisfies Record<string, { email: string; name: string; role: 'candidate' | 'hr' | 'company_admin' | 'moderator' }>;
