import { activePairs } from '../roles.js';

export function analysePalette({ swatches, roleMap }) {
  const checks = activePairs(roleMap, swatches);
  const failing = checks.filter((check) => !check.pass).length;
  const pairings = failing === 1 ? 'pairing' : 'pairings';
  const failures = `${failing} ${pairings}`;
  const verb = failing === 1 ? 'fails' : 'fail';
  const status = failing ? `AA fail: ${failures}` : 'AA pass';
  const description = failing ? `: ${failures} ${verb}` : ' role pairings pass';
  return {
    checks,
    failing,
    status,
    summary: failing ? `${failing} active ${pairings} ${verb}` : 'All active role pairings pass',
    warning: failing
      ? `${failures} ${verb} AA. The CSS and Tailwind exports include a warning comment.`
      : '',
    ariaLabel: `WCAG 2.2 AA${description}. Open contrast checks.`,
  };
}

export function paintBadge(badge, { failing, status }) {
  badge.classList.toggle('status-pass', !failing);
  badge.classList.toggle('status-fail', Boolean(failing));
  badge.querySelector('use').setAttribute('href', failing ? '#i-alert' : '#i-check');
  badge.querySelector('span').textContent = status;
}
