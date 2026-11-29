import { describe, expect, it } from 'vitest'
import { reconcile } from './reconcile'
import type { RawSms, Transaction } from './types'

const sms = (body: string, when: string, sender = 'COMBANK') => ({ sender, body, received_at: new Date(when).toISOString() })
const tx = (p: Partial<Transaction>): Transaction => ({
  id: crypto.randomUUID(),
  account_id: null,
  category_id: null,
  amount: 0,
  direction: 'debit',
  occurred_at: new Date().toISOString(),
  merchant: null,
  note: null,
  source: 'manual',
  raw_sms_id: null,
  needs_review: false,
  currency: 'LKR',
  ...p,
})

const keells = 'Dear Cardholder, Purchase at KEELLS SUPER LK for LKR 2,450.00 on 10/11/26 01:23 PM has been authorised on your debit card ending #5370.'
const usd = 'Dear Cardholder, Purchase at UBER *TRIP HELP.UBER.COM NL for USD 18.40 on 12/11/26 09:05 PM has been authorised on your debit card ending #5370.'
const eur = 'Dear Cardholder, Purchase at LIDL DUBLIN IE for EUR 12.30 on 13/11/26 11:15 AM has been authorised on your debit card ending #5370.'

describe('reconcile', () => {
  it('splits backup SMS into already-received, matched by hand and missing', () => {
    const raw: RawSms = { id: 'r1', sender: 'COMBANK', body: keells, status: 'parsed', note: null, received_at: '2026-11-10T07:53:00Z' } as unknown as RawSms
    const txs = [
      tx({ amount: 2450, raw_sms_id: 'r1', source: 'sms', occurred_at: '2026-11-10T07:53:00Z' }),
      // entered by hand while abroad, one day off
      tx({ amount: 6100, orig_amount: 18.4, orig_currency: 'USD', occurred_at: '2026-11-13T10:00:00Z' }),
    ]
    const r = reconcile(
      [sms(keells, '2026-11-10T07:53:30Z'), sms(usd, '2026-11-12T15:35:30Z'), sms(eur, '2026-11-13T05:45:30Z'), sms('ComBank: Enjoy 20% off at Pizza Hut with your card. T&C apply.', '2026-11-11T05:00:00Z')],
      [raw],
      txs,
    )
    expect(r.items.map((i) => i.status)).toEqual(['seen', 'have', 'missing'])
    expect(r.items[2].parsed).toMatchObject({ amount: 12.3, currency: 'EUR' })
    expect(r.notPayments).toBe(1)
  })

  it('one entry only covers one SMS', () => {
    const a = 'Dear Cardholder, Purchase at CAFE LK for LKR 500.00 on 10/11/26 09:00 AM has been authorised on your debit card ending #5370.'
    const b = 'Dear Cardholder, Purchase at CAFE LK for LKR 500.00 on 10/11/26 04:00 PM has been authorised on your debit card ending #5370.'
    const r = reconcile([sms(a, '2026-11-10T03:30:10Z'), sms(b, '2026-11-10T10:30:10Z')], [], [tx({ amount: 500, occurred_at: '2026-11-10T04:00:00Z' })])
    expect(r.items.map((i) => i.status).sort()).toEqual(['have', 'missing'])
  })

  it('ignores duplicates inside the backup and amounts that differ', () => {
    const r = reconcile([sms(keells, '2026-11-10T07:53:30Z'), sms(keells, '2026-11-10T07:53:30Z')], [], [tx({ amount: 2400, occurred_at: '2026-11-10T07:53:00Z' })])
    expect(r.items).toHaveLength(1)
    expect(r.items[0].status).toBe('missing')
  })
})
