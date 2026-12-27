export const REPORT_STATUS = {
  open:      { label: 'New',       tone: 'danger' },
  reviewing: { label: 'In review', tone: 'warning' },
  resolved:  { label: 'Resolved',  tone: 'success' },
  dismissed: { label: 'Dismissed', tone: 'neutral' },
}

export const CHAT_STATUS = {
  waiting:  { label: 'Waiting',  tone: 'danger' },
  answered: { label: 'Answered', tone: 'success' },
  closed:   { label: 'Closed',   tone: 'neutral' },
}

/** Activity log: what happened, in words. */
export const ACTIONS = {
  verification_approved: { label: 'approved the verification of', tone: 'success' },
  verification_rejected: { label: 'rejected the verification of', tone: 'danger' },
  verification_revoked:  { label: 'took the verified badge from', tone: 'danger' },
  user_suspended:        { label: 'suspended', tone: 'danger' },
  user_reactivated:      { label: 'reactivated', tone: 'success' },
  listing_removed:       { label: 'removed the listing', tone: 'danger' },
  listing_restored:      { label: 'restored the listing', tone: 'success' },
  report_open:           { label: 'reopened the report about', tone: 'warning' },
  report_reviewing:      { label: 'started reviewing the report about', tone: 'warning' },
  report_resolved:       { label: 'resolved the report about', tone: 'success' },
  report_dismissed:      { label: 'dismissed the report about', tone: 'neutral' },
}

export const REJECT_REASONS = [
  'The document is not readable. Please upload a clearer photo or scan.',
  'The company name on the document does not match your profile.',
  'The registration number does not match the document.',
  'The document has expired. Please upload a current one.',
]

export const REMOVE_REASONS = [
  'The description or photos do not match the item.',
  'This item is not allowed on SecondShift.',
  'We could not confirm who owns this item.',
  'This is a duplicate of another listing.',
]

export const SUSPEND_REASONS = [
  'Repeated reports from other users.',
  'Suspected fraud. Contact support to clear this up.',
  'Listings that break our rules after a warning.',
]
