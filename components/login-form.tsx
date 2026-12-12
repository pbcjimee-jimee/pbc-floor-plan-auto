'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { signIn, type SignInState } from '@/lib/actions/auth'
import type { ErrorCode } from '@/lib/actions/types'
import { Icon } from './icons'

export type LoginFormText = {
  email: string
  password: string
  submit: string
  pending: string
  errorLabel: string
  invalidInput: string
  invalidCredentials: string
  notConfigured: string
  unavailable: string
  failed: string
}

// 오류 문구는 지금 언어의 문구로 다시 고른다(언어를 바꿔도 오류가 새 언어로 보이게).
function errorText(code: ErrorCode, t: LoginFormText): string {
  if (code === 'validation') return t.invalidInput
  if (code === 'auth') return t.invalidCredentials
  if (code === 'config') return t.notConfigured
  if (code === 'unavailable') return t.unavailable
  return t.failed
}

const inputClass =
  'block min-h-[44px] w-full rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-3 text-[16px] text-ink ' +
  'aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)]'

export function LoginForm({ text }: { text: LoginFormText }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, null)
  // 오류로 돌아와도 이메일은 남긴다(비밀번호는 비운다).
  const [email, setEmail] = useState('')
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  const error = state && !state.ok ? state.error : null
  const badFields = error?.fields ?? []
  const emailInvalid = badFields.includes('email')
  const passwordInvalid = badFields.includes('password')

  // 오류가 오면 고칠 칸으로 포커스를 옮긴다.
  useEffect(() => {
    if (!error) return
    if (emailInvalid) emailRef.current?.focus()
    else passwordRef.current?.focus()
  }, [error, emailInvalid])

  return (
    <form action={action} noValidate aria-busy={pending} className="mt-6 grid gap-4">
      {error ? (
        <div
          id="login-error"
          role="alert"
          className="flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45] text-ink"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          <p className="m-0">
            <span className="sr-only">{text.errorLabel}: </span>
            {errorText(error.code, text)}
          </p>
        </div>
      ) : null}

      <div className="grid gap-[6px]">
        <label htmlFor="login-email" className="text-[13px] font-semibold text-deep">
          {text.email}
        </label>
        <input
          ref={emailRef}
          id="login-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={emailInvalid || undefined}
          aria-describedby={emailInvalid ? 'login-error' : undefined}
          className={inputClass}
        />
      </div>

      <div className="grid gap-[6px]">
        <label htmlFor="login-password" className="text-[13px] font-semibold text-deep">
          {text.password}
        </label>
        <input
          ref={passwordRef}
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={passwordInvalid || undefined}
          aria-describedby={passwordInvalid ? 'login-error' : undefined}
          className={inputClass}
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        className="mt-1 flex min-h-[44px] w-full items-center justify-center rounded-[var(--r-button)] bg-deep px-[14px] font-[650] text-[var(--on-deep)] hover:brightness-[.92] active:translate-y-px disabled:cursor-progress disabled:opacity-80"
      >
        {pending ? text.pending : text.submit}
      </button>
    </form>
  )
}
