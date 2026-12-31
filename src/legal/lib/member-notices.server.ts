// Called ONLY by the BOLD service-authenticated queue handler. No credentials,
// jobs, destination addresses or notification copy come from request data.
type Channel = 'push' | 'email'
type Job = {
  channel: Channel
  stage: number
  delivery: string
  expires: string
  visit: string
  scheduled: string
  destination: string
  client?: string | null
}
type Mail = {
  from: string, to: string[], subject: string, text: string, idempotencyKey: string
}
type Options = {
  email?: (mail: Mail) => Promise<{ok: boolean, receipt?: string}>
  push?: { keyId?: string, key?: string }
}
type Source = { rpc: (method: string, args: Record<string,string>) => Promise<{data: unknown, error: unknown}> }
const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const zone = 'Australia/Sydney'
const sender = 'Bold Marketing <bookings@bold-marketing.com.au>'
const signingTokens = new Map<string, {value: string, until: number}>()
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '')
}

// Use the existing distribution topic. Only a key installed in BOLD's
// protected production configuration can sign. Never consult the test relay.
async function bearer(config: NonNullable<Options['push']>) {
  const {keyId, key} = config
  if (!keyId || !key || !/^[A-Z0-9]{10}$/.test(keyId)) throw Error('Push unavailable')
  const time = Math.floor(Date.now()/1000)
  const cached = signingTokens.get(keyId)
  if (cached && cached.until > time) return cached.value
  const body = key.replaceAll('\\n','\n').trim().match(/^-----BEGIN PRIVATE KEY-----\s+([a-zA-Z0-9+/=\s]+)-----END PRIVATE KEY-----$/)
  if (!body) throw Error('Push unavailable')
  const secret = Uint8Array.from(atob(body[1].replace(/\s/g,'')), c=>c.charCodeAt(0))
  const signingKey = await crypto.subtle.importKey('pkcs8', secret, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const bytes = new TextEncoder()
  const jwt = [ {alg:'ES256',kid:keyId}, {iss:'TY3J4RARM6',iat:time} ]
    .map(segment => encode(bytes.encode(JSON.stringify(segment)))).join('.')
  const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'}, signingKey, bytes.encode(jwt))
  const value = jwt + '.' + encode(new Uint8Array(signature))
  signingTokens.set(keyId, {value,until:time+2400})
  return value
}

function content(job: Job) {
  const date = new Date(job.scheduled)
  const label = date.toLocaleDateString('en-AU',{timeZone:zone,weekday:'short',day:'numeric',month:'short'})
  const time = date.toLocaleTimeString('en-AU',{timeZone:zone,hour:'numeric',minute:'2-digit',hour12:true})
    .replace(/\s+/g,' ').toLowerCase()
  const slot = label+' · '+time+' Sydney time'
  switch(job.stage) {
    case -1: return {title:'Booking rescheduled',body:slot}
    case 0: return {title:'New booking',body:slot}
    case 1: return {title:'Attendance reminder',body:slot+'. Please mark this consult as Showed up or No show.'}
    case 3: return {title:'Second attendance reminder',body:slot+'. Attendance is still unmarked. Please record the outcome.'}
    case 6: return {title:'Final attendance reminder',body:slot+'. Please record attendance today. This is your last reminder.'}
    default: throw Error('Invalid reminder')
  }
}

export async function deliver(job: Job, channel: Channel, options: Options, auth: string, send: typeof fetch) {
  if (!id.test(job.delivery) || !id.test(job.visit) || job.channel!==channel ||
      typeof job.destination!=='string' || !Number.isFinite(Date.parse(job.scheduled))) throw Error('Invalid reminder')
  const {title,body} = content(job)
  const remaining = Date.parse(job.expires)-Date.now()
  if (!Number.isFinite(remaining) || remaining<=0 || remaining>20000) return 'expired'
  if (channel==='email') {
    if (!options.email || job.stage<1 || !/^[a-z0-9._+%-]+@[a-z0-9.-]+[.][a-z]{2,}$/.test(job.destination))
      throw Error('Invalid attendance recipient')
    const raw = typeof job.client==='string' ? job.client.trim().slice(0,96) : ''
    // Headers can only contain a short, plain name. No markup or control characters.
    const prefix = /^[\p{L}\p{M} .’'()-]+$/u.test(raw) ? raw+' · ' : ''
    const result = await options.email({
      from:sender,to:[job.destination],subject:prefix+title,
      text:prefix+title+'\n\n'+body+'\n\nOpen Consults in Family Law Portal to record attendance.\n\nBold Marketing',
      idempotencyKey:'flp-member-'+job.delivery,
    })
    // The existing mail helper uses ok:false for uncertain network failures.
    return result.ok && result.receipt ? 'accepted' : 'unknown'
  }
  if (!auth || !/^(?:[0-9a-f]{2}){16,128}$/.test(job.destination)) throw Error('Invalid device')
  const result = await send('https://api.push.apple.com/3/device/'+job.destination,{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(8500),
    headers:{
      authorization:'bearer '+auth,'content-type':'application/json',
      'apns-topic':'com.theboldportal.prominent.pilot','apns-push-type':'alert',
      'apns-id':job.delivery,'apns-collapse-id':job.delivery,'apns-priority':'10','apns-expiration':'0',
    },
    // Show names only after the signed-in app has checked the current booking.
    body: JSON.stringify({member_visit:job.visit,member_day:job.stage,
      aps:{alert:{title,body},sound:'default','thread-id':job.stage>0?'attendance':'bookings'}}),
  })
  await result.body?.cancel()
  return result.status===200 ? 'accepted' : 'rejected'
}

export async function runMemberNotices(db: Source, options: Options) {
  const until = Date.now()+28000
  let accepted = 0, failures = 0
  let auth = ''
  if (options.push) {
    try { auth = await bearer(options.push) }
    catch { failures++ }
  }
  const channels: Channel[] = []
  if (auth) channels.push('push')
  if (options.email) channels.push('email')
  for (let i=0; i<20 && channels.length && Date.now()<until; i++) {
    const channel = channels.shift()!
    try {
      // One reservation at a time. No queue of old recipients or screenshots.
      const {data,error} = await db.rpc('flp_member_take',{p_channel:channel})
      if (error) throw Error('Reservation failed')
      if (data===null) continue
      const job = data as Job
      const status = await deliver(job,channel,options,auth,fetch)
      if (status==='unknown') throw Error('Unconfirmed delivery')
      const saved = await db.rpc('flp_member_finish',{p_delivery:job.delivery,p_status:status})
      if (saved.error || saved.data!==true || status!=='accepted') throw Error('Delivery not confirmed')
      accepted++
      channels.push(channel)
    } catch {
      // Stop just this channel. Unconfirmed jobs stay quarantined for review.
      failures++
    }
  }
  return { accepted, failures }
}
