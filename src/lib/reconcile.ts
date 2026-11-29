import { parseSms, type ImportedSms, type ParseResult } from './parser'
import type { RawSms, Transaction } from './types'

export type ParsedTxn = Extract<ParseResult, { kind: 'txn' }>

export interface CheckItem {
  sms: ImportedSms
  parsed: ParsedTxn
  /** seen = Kasi already received this exact SMS; have = a matching transaction exists (e.g. added by hand); missing = not in Kasi */
  status: 'seen' | 'have' | 'missing'
  match: Transaction | null
}

export interface CheckResult {
  items: CheckItem[]
  /** Bank messages in the range that aren't payments (promos, balance alerts, declined…) */
  notPayments: number
}

const smsKey = (s: { sender: string | null; body: string }) => `${(s.sender ?? '').toLowerCase()}|${s.body.replace(/\s+/g, ' ').trim()}`

const MAX_GAP = 48 * 3600 * 1000 // a hand-entered payment can be a day or so off (time zones abroad)

function sameMoney(t: Transaction, p: ParsedTxn) {
  if (t.direction !== p.direction) return false
  const near = (a: number | null | undefined, b: number) => a !== null && a !== undefined && Math.abs(a - b) < 0.01
  if (p.currency !== 'LKR') {
    if (t.orig_currency === p.currency && near(t.orig_amount, p.amount)) return true
    if (t.currency === p.currency && near(t.amount, p.amount)) return true
    return p.lkrAmount !== null && near(t.amount, p.lkrAmount)
  }
  return near(t.amount, p.amount) && (!t.orig_currency || t.orig_currency === 'LKR')
}

/**
 * Compares bank SMS from a phone backup with what Kasi already has.
 * Each existing transaction can only account for one SMS, so two identical
 * Rs. 500 payments on the same day are not hidden by a single entry.
 */
export function reconcile(list: ImportedSms[], rawSms: RawSms[], transactions: Transaction[]): CheckResult {
  const seenRaw = new Map(rawSms.map((r) => [smsKey(r), r]))
  const byRawId = new Map(transactions.filter((t) => t.raw_sms_id).map((t) => [t.raw_sms_id!, t]))
  const used = new Set<string>()
  const items: CheckItem[] = []
  const inList = new Set<string>()
  let notPayments = 0

  const sorted = [...list].sort((a, b) => a.received_at.localeCompare(b.received_at))
  const parsed: { sms: ImportedSms; p: ParsedTxn; raw: RawSms | undefined }[] = []
  for (const sms of sorted) {
    const k = smsKey(sms)
    if (inList.has(k)) continue // same message twice in the backup
    inList.add(k)
    const p = parseSms(sms.body, sms.sender, new Date(sms.received_at))
    if (p.kind !== 'txn') {
      notPayments++
      continue
    }
    parsed.push({ sms, p, raw: seenRaw.get(k) })
  }

  // 1) messages Kasi already received: claim their own transaction first
  for (const x of parsed) {
    if (!x.raw) continue
    const t = byRawId.get(x.raw.id) ?? null
    if (t) used.add(t.id)
    items.push({ sms: x.sms, parsed: x.p, status: 'seen', match: t })
  }
  // 2) the rest: look for the closest matching transaction (same amount, direction, within 2 days)
  for (const x of parsed) {
    if (x.raw) continue
    const when = x.p.occurredAt.getTime()
    let best: Transaction | null = null
    let bestGap = Infinity
    for (const t of transactions) {
      if (used.has(t.id) || !sameMoney(t, x.p)) continue
      const gap = Math.abs(new Date(t.occurred_at).getTime() - when)
      if (gap <= MAX_GAP && gap < bestGap) {
        best = t
        bestGap = gap
      }
    }
    if (best) used.add(best.id)
    items.push({ sms: x.sms, parsed: x.p, status: best ? 'have' : 'missing', match: best })
  }
  items.sort((a, b) => a.parsed.occurredAt.getTime() - b.parsed.occurredAt.getTime())
  return { items, notPayments }
}
