/**
 * Lightweight dynamic loader & TypeScript wrapper for Razorpay Checkout JS.
 * Loads https://checkout.razorpay.com/v1/checkout.js on demand without slowing initial PWA load.
 */

export interface RazorpaySuccessPayload {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface RazorpayCheckoutParams {
  key: string
  amount: number // in paise
  currency?: string
  name: string
  description: string
  order_id: string
  prefill?: {
    name?: string
    email?: string
    contact?: string
  }
  onSuccess: (payload: RazorpaySuccessPayload) => void | Promise<void>
  onDismiss?: () => void
  onError?: (message: string) => void
}

declare global {
  interface Window {
    Razorpay?: new (opts: any) => {
      open: () => void
      on: (event: string, cb: (resp: any) => void) => void
    }
  }
}

let scriptPromise: Promise<void> | null = null

export function loadRazorpayScript(): Promise<void> {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve()
  }
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]')
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout')), { once: true })
      return
    }
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      scriptPromise = null
      reject(new Error('Could not load Razorpay Checkout script. Check your internet connection.'))
    }
    document.body.appendChild(s)
  })
  return scriptPromise
}

export async function openRazorpayCheckout(params: RazorpayCheckoutParams): Promise<void> {
  await loadRazorpayScript()
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout is unavailable in this browser.')
  }
  const rzp = new window.Razorpay({
    key: params.key,
    amount: params.amount,
    currency: params.currency || 'INR',
    name: params.name,
    description: params.description,
    order_id: params.order_id,
    prefill: params.prefill,
    theme: {
      color: '#EAB308',
    },
    modal: {
      ondismiss: () => params.onDismiss?.(),
    },
    handler: (response: RazorpaySuccessPayload) => {
      void params.onSuccess(response)
    },
  })
  rzp.on('payment.failed', (resp: any) => {
    const desc = resp?.error?.description || resp?.error?.reason || 'Payment failed or cancelled'
    params.onError?.(desc)
  })
  rzp.open()
}
