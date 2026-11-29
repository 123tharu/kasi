import { CheckCircle2, ChevronDown, FileUp, Loader2, Plane } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from '../data/store'
import { bankByCode, detectBank, hasMoney, isSensitive, parseSmsBackupXml, type ImportedSms } from '../lib/parser'
import { fmt } from '../lib/money'
import { isoDate, parseIsoDate } from '../lib/period'
import { reconcile, type CheckItem } from '../lib/reconcile'
import { BackLink } from './More'
import { Button, Card, cx, Field, Input, inputCls, PageTitle, SectionTitle } from '../ui/ui'

interface Source {
  name: string
  list: ImportedSms[]
  /** pasted messages have no real "received" time, so the date range doesn't apply */
  pasted?: boolean
}

const itemKey = (i: CheckItem) => `${i.sms.sender ?? ''}|${i.sms.received_at}|${i.sms.body}`
const when = (d: Date) => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function ItemRow({ i, checked, onToggle }: { i: CheckItem; checked?: boolean; onToggle?: () => void }) {
  const p = i.parsed
  const bank = bankByCode(p.bank)?.name ?? detectBank(i.sms.sender, i.sms.body)?.name ?? i.sms.sender ?? ''
  const foreign = p.currency !== 'LKR'
  return (
    <label className={cx('flex items-center gap-3 rounded-2xl px-3 py-2.5', onToggle && 'cursor-pointer hover:bg-card2')}>
      {onToggle && <input type="checkbox" checked={checked} onChange={onToggle} className="h-5 w-5 shrink-0 accent-[var(--color-kiwi)]" />}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium">{p.merchant ?? (p.direction === 'credit' ? 'Money in' : 'Payment')}</div>
        <div className="truncate text-xs text-muted">
          {when(p.occurredAt)}
          {bank ? ` · ${bank}` : ''}
          {i.status === 'seen' ? ' · came in by SMS' : i.status === 'have' ? ' · you added it' : ''}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className={cx('num text-[15px] font-semibold', p.direction === 'credit' && 'text-kiwi')}>
          {p.direction === 'credit' ? '+' : ''}
          {fmt(p.amount, { cents: true, currency: p.currency })}
        </div>
        {foreign && <div className="text-[11px] text-warn">{p.lkrAmount ? fmt(p.lkrAmount, { cents: true }) : 'you confirm in Rs.'}</div>}
      </div>
    </label>
  )
}

export function ImportSms() {
  const { db, importSms, toast } = useStore()
  const now = new Date()
  const [from, setFrom] = useState(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)))
  const [to, setTo] = useState(isoDate(now))
  const [src, setSrc] = useState<Source | null>(null)
  const [paste, setPaste] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const [unticked, setUnticked] = useState<Set<string>>(new Set())
  const [showHave, setShowHave] = useState(false)
  const pending = db.raw_sms.filter((s) => s.status === 'new').length

  // 1) pick the messages in range, drop OTPs and personal texts
  const picked = useMemo(() => {
    if (!src) return null
    const start = parseIsoDate(from)
    const end = new Date(parseIsoDate(to).getTime() + 86400000)
    const inRange = src.pasted ? src.list : src.list.filter((s) => new Date(s.received_at) >= start && new Date(s.received_at) < end)
    let sensitive = 0
    let personal = 0
    const keep: ImportedSms[] = []
    for (const s of inRange) {
      if (isSensitive(s.body)) sensitive++
      else if (!hasMoney(s.body)) personal++
      else keep.push(s)
    }
    return { total: src.list.length, inRange: inRange.length, sensitive, personal, keep }
  }, [src, from, to])

  // 2) compare with what Kasi already has (updates live as missing ones are added)
  const check = useMemo(() => (picked ? reconcile(picked.keep, db.raw_sms, db.transactions) : null), [picked, db.raw_sms, db.transactions])
  const missing = check?.items.filter((i) => i.status === 'missing') ?? []
  const have = check?.items.filter((i) => i.status !== 'missing') ?? []
  const chosen = missing.filter((i) => !unticked.has(itemKey(i)))
  const foreignCount = chosen.filter((i) => i.parsed.currency !== 'LKR' && !i.parsed.lkrAmount).length

  function load(s: Source) {
    setSrc(s)
    setUnticked(new Set())
    setAdded(null)
    setShowHave(false)
  }

  async function onFile(f: File | undefined) {
    setError(null)
    if (!f) return
    try {
      const list = parseSmsBackupXml(await f.text())
      if (!list.length) throw new Error('No received messages found in this file.')
      load({ name: f.name, list })
    } catch (e) {
      setSrc(null)
      setError((e as Error).message)
    }
  }

  function checkPasted() {
    // One message per block; blocks are separated by a blank line.
    const list = paste
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean)
      .map((body) => ({ sender: null, body, received_at: new Date().toISOString() }))
    if (!list.length) return
    load({ name: 'Pasted messages', list, pasted: true })
    setPaste('')
  }

  async function addMissing() {
    const list = chosen.map((i) => i.sms)
    if (!list.length) return
    setError(null)
    setBusy(`Adding 0 of ${list.length}…`)
    try {
      const r = await importSms(list, (done) => setBusy(`Adding ${done} of ${list.length}…`))
      setAdded(r.added)
      toast(r.added ? `Adding ${r.added} payments…` : 'Nothing new to add')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const toggle = (i: CheckItem) =>
    setUnticked((s) => {
      const n = new Set(s)
      const k = itemKey(i)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  return (
    <div>
      <BackLink />
      <PageTitle title="Check past SMS" sub="Find bank payments Kasi missed, for any dates, and add only those." />

      {(pending > 0 || busy) && (
        <Card className="mb-5 flex items-center gap-3 p-4">
          <Loader2 className="animate-spin text-kiwi" size={20} />
          <div className="text-sm">{busy ?? `Logging transactions… ${pending} left. Keep Kasi open until this finishes.`}</div>
        </Card>
      )}
      {added !== null && !busy && pending === 0 && (
        <Card className="mb-5 flex items-start gap-3 p-4 text-sm">
          <CheckCircle2 className="mt-0.5 shrink-0 text-kiwi" size={20} />
          <div>
            Added <b>{added}</b> missing payment{added === 1 ? '' : 's'}. {db.transactions.some((t) => t.pending) ? 'Foreign ones are waiting on Home for you to confirm the rupee amount. ' : ''}Check Timeline, and More → Review for anything unclear.
          </div>
        </Card>
      )}

      <Card className="p-5">
        <div className="mb-3 font-semibold">1 · Back up your phone's messages</div>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
          <li>
            Install <b className="text-ink">SMS Backup &amp; Restore</b> (by SyncTech) from the Play Store.
          </li>
          <li>
            Tap <b className="text-ink">Back up</b>, keep <b className="text-ink">Messages</b> on and turn Calls off. Save it to your phone (or Google Drive to use it on the Mac).
          </li>
          <li>Choose the dates and the backup file below. The file is read on this device; OTPs and personal texts never leave it.</li>
        </ol>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-[170px_170px_1fr]">
          <Field label="From">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} min={from} max={isoDate(now)} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <div className="col-span-2 sm:col-span-1">
            <Field label="Backup file (.xml)">
              <label className={cx(inputCls, 'flex cursor-pointer items-center gap-2 text-muted hover:border-kiwi/60')}>
                <FileUp size={18} />
                <span className="truncate">{src && !src.pasted ? src.name : 'Choose file…'}</span>
                <input type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
            </Field>
          </div>
        </div>
        {error && <div className="mt-3 text-sm text-bad">{error}</div>}
      </Card>

      {picked && check && (
        <>
          <SectionTitle>2 · What Kasi found</SectionTitle>
          <Card className="p-5">
            <div className="text-sm text-muted">
              {src?.pasted
                ? `${picked.total} pasted message${picked.total === 1 ? '' : 's'}`
                : `${picked.total.toLocaleString()} messages in the file · ${picked.inRange.toLocaleString()} between ${parseIsoDate(from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} and ${parseIsoDate(to).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-card2 p-3">
                <div className="num text-2xl font-bold text-kiwi">{have.length}</div>
                <div className="text-xs text-muted">already in Kasi</div>
              </div>
              <div className={cx('rounded-2xl p-3', missing.length ? 'bg-warn/15' : 'bg-card2')}>
                <div className={cx('num text-2xl font-bold', missing.length > 0 && 'text-warn')}>{missing.length}</div>
                <div className="text-xs text-muted">missing</div>
              </div>
              <div className="rounded-2xl bg-card2 p-3">
                <div className="num text-2xl font-bold text-muted">{check.notPayments + picked.sensitive + picked.personal}</div>
                <div className="text-xs text-muted">not payments</div>
              </div>
            </div>

            {missing.length > 0 ? (
              <>
                <div className="mt-5 mb-1 flex items-center justify-between">
                  <div className="font-semibold">Missing from Kasi</div>
                  <button className="text-sm text-muted hover:text-ink" onClick={() => setUnticked(chosen.length ? new Set(missing.map(itemKey)) : new Set())}>
                    {chosen.length ? 'Untick all' : 'Tick all'}
                  </button>
                </div>
                <div className="-mx-3">
                  {missing.map((i) => (
                    <ItemRow key={itemKey(i)} i={i} checked={!unticked.has(itemKey(i))} onToggle={() => toggle(i)} />
                  ))}
                </div>
                {foreignCount > 0 && (
                  <div className="mt-3 flex items-start gap-2 rounded-2xl bg-warn/10 p-3 text-xs text-muted">
                    <Plane size={16} className="mt-0.5 shrink-0 text-warn" />
                    <span>
                      {foreignCount} foreign payment{foreignCount === 1 ? '' : 's'}: Kasi checks the exchange rate for each date, then asks you to confirm the rupee amount before it counts.
                    </span>
                  </div>
                )}
                <Button className="mt-4 w-full sm:w-auto" disabled={!chosen.length || !!busy} onClick={addMissing}>
                  Add {chosen.length} missing payment{chosen.length === 1 ? '' : 's'}
                </Button>
              </>
            ) : (
              <div className="mt-5 flex items-center gap-2 text-sm">
                <CheckCircle2 size={18} className="text-kiwi" /> Nothing missing{check.items.length ? '. Every payment in these dates is already in Kasi.' : '. No bank payments in these dates.'}
              </div>
            )}

            {have.length > 0 && (
              <div className="mt-5 border-t border-line pt-3">
                <button className="flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={() => setShowHave(!showHave)}>
                  <ChevronDown size={16} className={cx('transition', showHave && 'rotate-180')} />
                  {showHave ? 'Hide' : 'Show'} the {have.length} already in Kasi
                </button>
                {showHave && (
                  <div className="-mx-3 mt-2">
                    {have.map((i) => (
                      <ItemRow key={itemKey(i)} i={i} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </>
      )}

      <SectionTitle>Or paste messages</SectionTitle>
      <Card className="p-5">
        <p className="mb-3 text-sm text-muted">Copy bank SMS from your Messages app and paste them here. Leave an empty line between messages. Kasi checks them the same way.</p>
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} className={cx(inputCls, 'resize-y')} placeholder={'LKR 2,450.00 debited from AC **1234 …\n\nPurchase at KEELLS SUPER for LKR 3,420.50 …'} />
        <Button variant="soft" className="mt-3" disabled={!paste.trim() || !!busy} onClick={checkPasted}>
          Check pasted messages
        </Button>
      </Card>
      <p className="mt-4 text-xs text-faint">
        A payment counts as “already in Kasi” if Kasi got the same SMS, or you added one with the same amount within two days. Banks Kasi recognises: {['COMBANK', 'SAMPATH', 'HNB', 'NTB', 'BOC', 'PEOPLES'].map((c) => bankByCode(c)?.name).join(', ')} and more.
      </p>
    </div>
  )
}
