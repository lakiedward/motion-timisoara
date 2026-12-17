import { Link } from 'react-router-dom'

const linkClass =
  'text-primary min-h-touch-target inline-flex items-center underline underline-offset-4'

export function SignupTermsNote() {
  return (
    <p className="text-muted-foreground text-center text-xs leading-relaxed">
      Creând contul, accepți{' '}
      <Link to="/termeni" className={linkClass}>
        Termenii și condițiile
      </Link>{' '}
      și confirmi că ai citit{' '}
      <Link to="/confidentialitate" className={linkClass}>
        Politica de confidențialitate
      </Link>
      .
    </p>
  )
}
