import { Check, Copy, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '../data/store'
import { sheetsScript } from '../lib/sheetsScript'
import updateSql from '../../supabase/sheets-backup.sql?raw'
import { BackLink, Step } from './More'
import { Button, Card, PageTitle } from '../ui/ui'

export function SheetsBackup() {
  const { db, backend } = useStore()
  const [copied, setCopied] = useState<string | null>(null)
  const token = db.settings?.export_token
  const base = backend.ingestUrl?.replace(/\/rest\/v1\/rpc\/ingest_sms$/, '')
  const script = token && base && backend.anonKey ? sheetsScript(base, backend.anonKey, token) : null

  async function copy(what: string, text: string | null) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      /* clipboard blocked: the text is shown below to copy by hand */
    }
  }

  return (
    <div>
      <BackLink />
      <PageTitle title="Google Sheets backup" sub="A copy of every SMS and transaction in your own Google Drive, one tab per year, refreshed every hour." />

      {backend.kind !== 'supabase' ? (
        <Card className="p-5 text-sm text-muted">Available once Kasi is connected to your database.</Card>
      ) : !script ? (
        <Card className="p-5">
          <p className="mb-5 text-sm text-muted">First, a one-time update to your Kasi database. Do it on your laptop.</p>
          <Step n={1} title="Copy the update">
            <Button variant="soft" onClick={() => copy('sql', updateSql)}>
              {copied === 'sql' ? <Check size={16} /> : <Copy size={16} />} {copied === 'sql' ? 'Copied' : 'Copy database update'}
            </Button>
          </Step>
          <Step n={2} title="Run it in Supabase">
            <p>
              Open{' '}
              <a href="https://supabase.com/dashboard/projects" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-kiwi hover:underline">
                supabase.com <ExternalLink size={13} />
              </a>{' '}
              → project <b className="text-ink">Kasi</b> → <b className="text-ink">SQL Editor</b> (left side) → <b className="text-ink">+ New query</b>. Paste, then press <b className="text-ink">Run</b>. It should say “Success. No rows returned”.
            </p>
          </Step>
          <Step n={3} title="Come back here">
            <Button variant="soft" onClick={() => location.reload()}>
              Reload Kasi
            </Button>
          </Step>
        </Card>
      ) : (
        <Card className="p-5">
          <p className="mb-5 text-sm text-muted">Do this once, on your laptop (Apps Script doesn't work well on a phone).</p>
          <Step n={1} title="Open a Google Sheet">
            <p>
              Use the <b className="text-ink">Kasi backup</b> sheet in your Google Drive, or make a new one at{' '}
              <a href="https://sheets.new" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-kiwi hover:underline">
                sheets.new <ExternalLink size={13} />
              </a>
              .
            </p>
          </Step>
          <Step n={2} title="Add the Kasi script">
            <p>
              In the sheet, open <b className="text-ink">Extensions → Apps Script</b>. Delete what's there, paste the script, and press <b className="text-ink">Save</b> (💾).
            </p>
            <Button variant="soft" className="mt-1" onClick={() => copy('script', script)}>
              {copied === 'script' ? <Check size={16} /> : <Copy size={16} />} {copied === 'script' ? 'Copied' : 'Copy script'}
            </Button>
          </Step>
          <Step n={3} title="Run it once">
            <p>
              At the top, choose <b className="text-ink">setup</b> in the function list and press <b className="text-ink">Run</b>. Google asks you to allow it: pick your account → <b className="text-ink">Advanced</b> → <b className="text-ink">Go to project (unsafe)</b> → <b className="text-ink">Allow</b>. That warning shows because you wrote the script yourself, not Google.
            </p>
            <p>Tabs appear for each year, like <b className="text-ink">SMS 2026</b> and <b className="text-ink">Transactions 2026</b>, with everything Kasi has captured. From 1 January, 2027 gets its own tabs. It refreshes every hour, even when Kasi is closed.</p>
          </Step>
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer text-muted hover:text-ink">Show the script</summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded-2xl bg-card2 p-3 text-[11px] leading-snug text-ink/80">{script}</pre>
          </details>
          <p className="mt-4 text-xs text-faint">
            The script holds a private key that can read your Kasi data. Keep the sheet private and don't share the script. Times show when each SMS arrived, when Kasi captured it, and when the payment was made.
          </p>
        </Card>
      )}
    </div>
  )
}
