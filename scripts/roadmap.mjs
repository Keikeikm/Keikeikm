import { createHash } from 'node:crypto';

export const themes = {
  light: { bg: '#ffffff', card: '#f6f6f6', text: '#202322', muted: '#6d706f', faded: '#898c8a', line: '#dedfdf', track: '#f1f2f1', green: '#579f7b', check: '#00a63d', solid: '#202322', inverse: '#ffffff', amber: '#aa7b29' },
  dark: { bg: '#0d1117', card: '#161b22', text: '#e6edf3', muted: '#9da7b3', faded: '#8c959f', line: '#30363d', track: '#21262d', green: '#67b68e', check: '#5bce83', solid: '#e6edf3', inverse: '#0d1117', amber: '#d5ab61' },
};

export function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

export function validateConfig(config) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(config.repository)) throw new Error('repository must be owner/repo');
  if (!['demo', 'github'].includes(config.source)) throw new Error('source must be demo or github');
  for (const key of ['title', 'description', 'badge', 'heading', 'label', 'inProgressLabel']) {
    if (typeof config[key] !== 'string' || !config[key].trim()) throw new Error(`${key} must be non-empty text`);
  }
  if (config.title.length > 40 || config.badge.length > 24 || config.heading.length > 40 || config.description.length > 220) {
    throw new Error('Keep title/heading ≤ 40, badge ≤ 24, description ≤ 220 characters');
  }
  return config;
}

export function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function validateTasks(tasks) {
  if (!Array.isArray(tasks)) throw new Error('Roadmap data must be an array');
  const ids = new Set();
  return tasks.map(task => {
    if (typeof task.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(task.id) || ids.has(task.id)) throw new Error('Task IDs must be unique and contain only letters, digits, _ or -');
    ids.add(task.id);
    if (typeof task.title !== 'string' || !task.title.trim() || task.title.length > 256) throw new Error('Task title must contain 1–256 characters');
    if (typeof task.focus !== 'string' || task.focus.length > 240) throw new Error('Task focus must be text up to 240 characters');
    if (!['completed', 'in-progress', 'planned'].includes(task.status)) throw new Error(`Invalid status: ${task.status}`);
    if (task.url && !safeUrl(task.url)) throw new Error('Task links must be HTTPS URLs');
    return { ...task, url: task.url ? safeUrl(task.url) : undefined };
  });
}

function field(body, heading) {
  const sections = String(body ?? '').split(/^###\s+/m).slice(1);
  const section = sections.find(s => s.split('\n')[0].trim().toLowerCase() === heading.toLowerCase());
  const value = section?.split('\n').slice(1).join(' ').trim();
  return value && value !== '_No response_' ? value : '';
}

export function tasksFromIssues(issues, config) {
  return validateTasks(issues
    .filter(issue => !issue.pull_request && issue.labels?.some(label => (typeof label === 'string' ? label : label.name) === config.label))
    .filter(issue => !(issue.state === 'closed' && issue.state_reason === 'not_planned'))
    .sort((a, b) => a.number - b.number)
    .map(issue => ({
      id: `issue-${issue.number}`,
      title: issue.title.replace(/^\[Roadmap\]\s*/i, '').trim(),
      focus: field(issue.body, 'Technical focus').slice(0, 240) || 'Open-source project',
      status: issue.state === 'closed' ? 'completed' : issue.labels.some(label => (typeof label === 'string' ? label : label.name) === config.inProgressLabel) ? 'in-progress' : 'planned',
      url: safeUrl(field(issue.body, 'Project link')) || `https://github.com/${config.repository}/issues/${issue.number}`,
    })));
}

// Estimate text widths without foreignObject, scripts, or externally loaded fonts.
function textWidth(text, size) {
  return [...text].reduce((sum, c) => sum + (/[^\u0000-\u00ff]/.test(c) ? 1 : /[ilI.,'!:;| ]/.test(c) ? 0.28 : /[MW@%]/.test(c) ? 0.9 : 0.57) * size, 0);
}

export function wrapText(text, maxWidth, size) {
  const lines = [];
  let line = '';
  for (const word of String(text).trim().split(/\s+/)) {
    if (line && textWidth(`${line} ${word}`, size) > maxWidth) { lines.push(line); line = ''; }
    for (const char of (line ? ' ' : '') + word) {
      if (line && textWidth(line + char, size) > maxWidth) { lines.push(line.trimEnd()); line = ''; }
      line += char;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines.length ? lines : [''];
}

function text(x, y, value, size, color, extra = '') {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" ${extra}>${escapeXml(value)}</text>`;
}

function svg(width, height, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${escapeXml(label)}</title><g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, 'Noto Sans', sans-serif">${body}</g></svg>\n`;
}

// Keep every row bounded, even when an Issue contains a paragraph as its focus.
// Full text remains in the image title, alt text, and linked project/Issue.
export function ellipsize(value, width, size) {
  const clean = String(value).replace(/\s+/g, ' ').trim();
  if (textWidth(clean, size) <= width) return clean;
  let result = '';
  for (const char of clean) {
    if (textWidth(result + char + '…', size) > width) break;
    result += char;
  }
  return result.trimEnd() + '…';
}

export function renderHeader(config, tasks, theme, mobile = false) {
  const c = themes[theme], w = mobile ? 360 : 720;
  const completed = tasks.filter(t => t.status === 'completed').length;
  let body = text(0, 21, ellipsize(config.heading, w - 130, 16), 16, c.text, 'font-weight="600"');
  body += text(w, 20, `${completed} / ${tasks.length} done`, 12, c.muted, 'text-anchor="end"');
  body += `<rect x="${w - 80}" y="28" width="80" height="3" rx="1.5" fill="${c.track}"/>`;
  if (completed) body += `<rect x="${w - 80}" y="28" width="${80 * completed / tasks.length}" height="3" rx="1.5" fill="${c.green}"/>`;
  return svg(w, 40, `${config.heading}. ${completed} of ${tasks.length} projects completed. ${config.source === 'demo' ? 'Example data.' : ''}`, body);
}

export function renderCard(task, theme, mobile = false) {
  const c = themes[theme], w = mobile ? 360 : 720;
  const done = task.status === 'completed', active = task.status === 'in-progress';
  const color = done ? c.green : active ? c.amber : c.faded;
  let body = `<rect x="1" y="10" width="12" height="12" rx="3" fill="${done ? c.green : 'none'}" stroke="${color}"/>`;
  if (done) body += `<path d="M3.5 16l2.5 2.5 4.5-5" fill="none" stroke="${c.inverse}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (active) body += `<path d="M4 16h6" stroke="${c.amber}" stroke-width="1.5" stroke-linecap="round"/>`;
  body += text(25, 21, ellipsize(task.title, w - 29, 14), 14, done ? c.faded : c.text, done ? 'text-decoration="line-through"' : '');
  body += text(25, 39, ellipsize(task.focus, w - 29, 12), 12, c.muted);
  body += `<path d="M25 51.5H${w}" stroke="${c.line}" stroke-opacity=".5"/>`;
  return svg(w, 52, `${task.title}. ${task.status}. ${task.focus}`, body);
}

export function renderEmpty(theme, mobile = false) {
  const c = themes[theme], w = mobile ? 360 : 720;
  return svg(w, 36, 'No projects on the roadmap yet.', text(0, 22, 'No projects yet. More soon.', 13, c.muted));
}

export function renderFooter(config, theme, mobile = false) {
  const w = mobile ? 360 : 720;
  return svg(w, 24, 'Demo roadmap · Example projects.', text(0, 16, 'Demo roadmap · Example projects.', 11, themes[theme].muted));
}

export function assetReference(path, content) {
  return `${path}?v=${createHash('sha256').update(content).digest('hex').slice(0, 12)}`;
}

export function picture(name, alt, assets, url) {
  const ref = suffix => escapeXml(assetReference(`assets/roadmap/${name}${suffix}.svg`, assets[`${name}${suffix}.svg`]));
  const content = `<picture>\n  <source media="(prefers-color-scheme: dark) and (max-width: 600px)" srcset="${ref('-dark-mobile')}">\n  <source media="(max-width: 600px)" srcset="${ref('-light-mobile')}">\n  <source media="(prefers-color-scheme: dark)" srcset="${ref('-dark')}">\n  <img src="${ref('-light')}" alt="${escapeXml(alt)}" width="720">\n</picture>`;
  return url ? `<a href="${escapeXml(url)}">\n${content}\n</a>` : content;
}

export function createAssets(config, tasks) {
  const assets = {};
  for (const theme of Object.keys(themes)) {
    for (const mobile of [false, true]) {
      const suffix = `${theme}${mobile ? '-mobile' : ''}.svg`;
      assets[`header-${suffix}`] = renderHeader(config, tasks, theme, mobile);
      for (const task of tasks) assets[`${task.id}-${suffix}`] = renderCard(task, theme, mobile);
      if (!tasks.length) assets[`empty-${suffix}`] = renderEmpty(theme, mobile);
      if (config.source === 'demo') assets[`footer-${suffix}`] = renderFooter(config, theme, mobile);
    }
  }
  return assets;
}

export function readmeContent(config, tasks, assets) {
  const issuesUrl = `https://github.com/${config.repository}/issues?q=${encodeURIComponent(`is:issue label:"${config.label}"`)}`;
  const content = [picture('header', `${config.title} — ${tasks.filter(t => t.status === 'completed').length} / ${tasks.length} completed${config.source === 'demo' ? ' (example data)' : ''}`, assets)];
  for (const task of tasks) content.push(picture(task.id, `${task.title} — ${task.status} · ${task.focus}${config.source === 'demo' ? ' (example)' : ''}`, assets, task.url || `docs/EXAMPLES.md#${task.id}`));
  if (!tasks.length) content.push(picture('empty', 'No projects on the roadmap yet.', assets, issuesUrl));
  if (config.source === 'demo') content.push(picture('footer', 'Example projects — replace with your own plans.', assets));
  return `<!-- ROADMAP:START -->\n<!-- Generated by npm run build; edit roadmap/config.json or your roadmap Issues. -->\n\n${content.join('\n<br>\n')}\n\n<sub><a href="${escapeXml(issuesUrl)}">All projects</a> · <a href="https://github.com/${config.repository}/issues/new?template=idea.yml">Suggest an idea</a></sub>\n\n<!-- ROADMAP:END -->`;
}

export function replaceReadme(current, generated) {
  const start = '<!-- ROADMAP:START -->', end = '<!-- ROADMAP:END -->';
  if (current.split(start).length !== 2 || current.split(end).length !== 2 || current.indexOf(end) < current.indexOf(start)) throw new Error('README must contain exactly one ROADMAP:START / ROADMAP:END pair');
  return current.slice(0, current.indexOf(start)) + generated + current.slice(current.indexOf(end) + end.length);
}

export async function fetchIssues(repository, label, token, fetchImpl = fetch) {
  const issues = [];
  for (let page = 1; ; page++) {
    const url = new URL(`https://api.github.com/repos/${repository}/issues`);
    url.search = new URLSearchParams({ state: 'all', labels: label, per_page: '100', page: String(page), sort: 'created', direction: 'asc' });
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'open-source-lab-profile', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GitHub Issues request failed (HTTP ${response.status}); existing generated files were kept.`);
    const batch = await response.json();
    if (!Array.isArray(batch)) throw new Error('Unexpected GitHub Issues response');
    issues.push(...batch);
    if (batch.length < 100) return issues;
  }
}
