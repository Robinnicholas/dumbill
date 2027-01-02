import "./login.css";

/** The words and the picture beside the login form. Nobody is signed in yet, so no gym is named. */
export function Logo() {
  return (
    <div className="gym-login">
      <BigPlate />
      <p className="gym-login__name">
        <span className="gym-login__mark">
          <Icon />
        </span>
        Gym back office
      </p>
      <h1 className="gym-login__title">See who needs you today</h1>
      <p className="gym-login__intro">Members, payments, leads and follow-ups in one place.</p>
    </div>
  );
}

/** Under the login form. The app sends no email, so there is no link for a new password. */
export function LoginHelp() {
  return <p className="gym-note gym-login__help">Forgot your password? The gym&apos;s owner can set a new one for you.</p>;
}

/** A weight plate, as the home mark at the top of every screen. */
export function Icon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden>
      <circle cx="12" cy="12" r="12" fill="var(--theme-elevation-900)" />
      <circle cx="12" cy="12" r="8.4" fill="none" stroke="var(--theme-elevation-0)" strokeOpacity="0.55" strokeWidth="1" />
      <circle cx="12" cy="12" r="2.6" fill="var(--theme-elevation-0)" />
    </svg>
  );
}

/** The plate of the public page, in the colours of the theme. */
function BigPlate() {
  return (
    <svg viewBox="0 0 400 400" className="gym-login__plate" aria-hidden>
      <circle cx="200" cy="200" r="200" fill="var(--plate)" />
      <circle cx="200" cy="200" r="186" fill="none" stroke="var(--plate-edge)" strokeWidth="3" />
      <circle cx="200" cy="200" r="120" fill="none" stroke="var(--plate-edge)" strokeWidth="26" />
      <circle cx="200" cy="200" r="46" fill="var(--plate-edge)" />
      <circle cx="200" cy="200" r="20" fill="var(--floor)" />
    </svg>
  );
}
