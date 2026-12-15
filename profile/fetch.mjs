// Reads public GitHub data for the user in config.json and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits cleanly (render.mjs then uses sample data).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
// PROFILE_TOKEN (your own classic token, read:user) also counts private commits; GITHUB_TOKEN sees public ones.
const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set, skipping fetch. The cards will use sample data.');
  process.exit(0);
}

const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100, orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
      }
    }
    contributionsCollection {
      contributionYears
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

async function gql(q, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query: q, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data?.user) {
    console.error('GitHub API error:', JSON.stringify(json.errors ?? json).slice(0, 500));
    process.exit(1);
  }
  return json.data.user;
}

const u = await gql(query, { login: config.username });

// All-time totals: one contributions window per year since the account started.
const years = u.contributionsCollection.contributionYears;
const yearQuery = `query($login: String!) { user(login: $login) { ${years.map((y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions restrictedContributionsCount contributionCalendar { totalContributions } }`).join(' ')} } }`;
const perYear = Object.values(await gql(yearQuery, { login: config.username }));
const allTime = {
  contributions: perYear.reduce((s, y) => s + y.contributionCalendar.totalContributions, 0),
  commits: perYear.reduce((s, y) => s + y.totalCommitContributions, 0),
  private: perYear.reduce((s, y) => s + y.restrictedContributionsCount, 0),
  since: Math.min(...years),
};
const languages = {};
for (const repo of u.repositories.nodes) {
  for (const e of repo.languages.edges) {
    languages[e.node.name] ??= { size: 0, color: e.node.color };
    languages[e.node.name].size += e.size;
  }
}
const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays)
  .map((d) => ({ date: d.date, count: d.contributionCount }));

const data = {
  fetchedAt: new Date().toISOString(),
  commits: u.contributionsCollection.totalCommitContributions,
  pullRequests: u.pullRequests.totalCount,
  issues: u.issues.totalCount,
  stars: u.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0),
  repos: u.repositories.totalCount,
  followers: u.followers.totalCount,
  totalContributions: u.contributionsCollection.contributionCalendar.totalContributions,
  allTime,
  days,
  languages,
};

// A private profile can hide the calendar from the Actions token. Empty data would wipe the real cards, so stop instead.
if (data.totalContributions === 0 && allTime.contributions === 0) {
  console.error('GitHub returned no contributions (profile private?). Add a PROFILE_TOKEN secret. Keeping the old cards.');
  process.exit(1);
}

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2));
console.log(`Saved data for ${config.username}: ${data.totalContributions} contributions this year, ${allTime.contributions} all time (${allTime.commits} public commits), ${data.repos} repos.`);
