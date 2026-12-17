import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { api } from '../api'
import { Alert, Dialog, useToast } from '../ui'
import { MARKS } from '../wordLayout'
import { readSample } from '../WordPaper'

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const MAX = 2e6 // characters of base64, about 1.5 MB

/** Uploads a Word sample that becomes the layout of one paper. "trial" is a sample that is not in use yet. */
export default function LayoutUpload({ paper, layout, trial, setTrial, onSaved }) {
  const toast = useToast()
  const file = useRef()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)
  const name = (k) => MARKS[paper][k]

  const pick = async (e) => {
    const picked = e.target.files[0]
    e.target.value = ''
    if (!picked) return
    setError('')
    if (!/\.docx$/i.test(picked.name)) return setError('Choose a Word file that ends in .docx. Have a PDF or an older Word file? Open it in Word and use File, Save As, Word Document.')
    setBusy(true)
    try {
      const sample = await readSample(picked, paper)
      if (sample.file.length > MAX) setError('This file is too large. Use smaller pictures in it and try again.')
      else setTrial({ ...sample, name: picked.name })
    } catch { setError('This file can’t be read. Open it in Word, save it again as a Word Document, and try once more.') }
    setBusy(false)
  }
  const send = async (work, message) => {
    if (busy) return
    setBusy(true)
    try { onSaved(await work()); setTrial(null); setAsk(false); setError(''); toast(message) } catch (x) { setError(x.message) }
    setBusy(false)
  }
  /** With the marks in it, to move or add one in Word */
  const download = async () => {
    try {
      const data = trial?.file || (await api('GET', `/paper-layout/${paper}`)).file
      const a = Object.assign(document.createElement('a'), { href: `data:${WORD};base64,${data}`, download: `${paper}-layout.docx` })
      a.click()
    } catch (x) { setError(x.message) }
  }
  const button = (label, main) => <button type="button" className={`btn ${main ? 'btn-main' : ''}`} aria-busy={busy} onClick={() => file.current.click()}><Upload size={16} /> {label}</button>
  const extra = Object.keys(MARKS[paper]).filter((k) => trial && !trial.found.includes(k) && !trial.missing.includes(k))

  return (
    <div className="grid gap-3">
      <p className="label mb-0!">Your own layout</p>
      <input ref={file} type="file" accept={`.docx,${WORD}`} className="hidden" aria-label={`Word sample for the ${paper}`} onChange={pick} />
      {error && !ask && <Alert>{error}</Alert>}
      {trial ? (
        <>
          <p className="text-sm break-words"><b>{trial.name}</b></p>
          {trial.missing.length > 0
            ? <Alert>This sample can’t be used yet. The CRM couldn’t find the place for: {trial.missing.map((k) => name(k).toLowerCase()).join(', ')}. Download it, type the marks below where they belong, and upload it again.</Alert>
            : <p className="text-sm">Check the preview. If every detail is in its place, use this layout.</p>}
          <details className="text-sm">
            <summary className="font-semibold">{trial.found.length} details found</summary>
            <p className="mt-2 text-muted">{trial.found.map(name).join(', ')}</p>
          </details>
          {(extra.length > 0 || trial.missing.length > 0) && (
            <details className="text-sm" open={trial.missing.length > 0}>
              <summary className="font-semibold">Add or move a detail yourself</summary>
              <p className="mt-2 text-muted">In Word, type the mark where the detail belongs, with the { } brackets. These are not in your sample:</p>
              <ul className="mt-2 grid gap-1">{[...trial.missing, ...extra].map((k) => <li key={k}><code className="rounded bg-soft px-1.5 py-0.5">{`{${k}}`}</code> {name(k)}</li>)}</ul>
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            {trial.missing.length === 0 && <button type="button" className="btn btn-main" aria-busy={busy} onClick={() => send(() => api('PUT', `/paper-layout/${paper}`, { name: trial.name, file: trial.file }), `Your layout is used for every ${paper}`)}>Use this layout</button>}
            {button('Another file')}
            <button type="button" className="btn" onClick={download}>Download with marks</button>
            <button type="button" className="btn" onClick={() => { setTrial(null); setError('') }}>Cancel</button>
          </div>
        </>
      ) : layout ? (
        <>
          <p className="text-sm">In use: <b className="break-words">{layout.name}</b>. Logo, colours, lettering and wording for the {paper} come from this file. To change them, change the file in Word and upload it again.</p>
          <div className="flex flex-wrap gap-2">
            {button('Upload a new one')}
            <button type="button" className="btn" onClick={download}>Download it</button>
            <button type="button" className="btn text-bad" onClick={() => { setError(''); setAsk(true) }}>Stop using it</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Upload a sample {paper} made in Word (.docx). The CRM finds where the customer, products and totals belong, and uses the sample as the layout.</p>
          <div>{button('Upload sample', true)}</div>
        </>
      )}
      {ask && (
        <Dialog title="Stop using your own layout?" onClose={() => setAsk(false)}>
          <p className="mb-4 text-muted">Every {paper} goes back to the CRM’s own layout. The uploaded file is deleted here, so download it first if you have no other copy.</p>
          {error && <div className="mb-4"><Alert>{error}</Alert></div>}
          <div className="grid grid-cols-2 gap-2"><button type="button" className="btn" onClick={() => setAsk(false)}>Keep it</button><button type="button" className="btn btn-bad" aria-busy={busy} onClick={() => send(() => api('DELETE', `/paper-layout/${paper}`), 'Back to the CRM’s own layout')}>Stop using it</button></div>
        </Dialog>
      )}
    </div>
  )
}
