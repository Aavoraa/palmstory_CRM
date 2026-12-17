import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { chatLink, kindFor, message, messageKinds } from '../whatsapp'
import { Choices, Dialog, Field } from '../ui'

/** Pick a ready-made message, change it if needed, and continue in WhatsApp. Nothing is sent from here. */
export default function WhatsApp({ o, onClose }) {
  const [kind, setKind] = useState(() => kindFor(o))
  const [text, setText] = useState(() => message(kindFor(o), o))
  const pick = (k) => { setKind(k); setText(message(k, o)) }
  return (
    <Dialog title={`WhatsApp to ${o.customer_name}`} onClose={onClose}>
      <div className="grid gap-4">
        <Choices label="Message" hideLabel value={kind} onChange={pick} options={messageKinds(o)} />
        <Field as="textarea" rows={11} label="Message" hint="You can change it here. *Stars* make words bold in WhatsApp." value={text} onChange={(e) => setText(e.target.value)} />
        <a className="btn btn-main" href={chatLink(o.phone, text.trim())} target="_blank" rel="noopener noreferrer" onClick={onClose}><MessageCircle size={16} /> Open WhatsApp</a>
        <p className="text-center text-sm text-muted">+91 {o.phone}. Press send there. Or <a className="link" href={chatLink(o.phone)} target="_blank" rel="noopener noreferrer" onClick={onClose}>open the chat without a message</a>.</p>
      </div>
    </Dialog>
  )
}
