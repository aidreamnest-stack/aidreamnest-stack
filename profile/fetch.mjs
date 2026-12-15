// Reads public GitHub data for the user in config.json and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits cleanly (render.mjs then uses sample data).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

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
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
  body: JSON.stringify({ query, variables: { login: config.username } }),
});
const json = await res.json();
if (!res.ok || json.errors || !json.data?.user) {
  console.error('GitHub API error:', JSON.stringify(json.errors ?? json).slice(0, 500));
  process.exit(1);
}

const u = json.data.user;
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
  days,
  languages,
};

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2));
console.log(`Saved data for ${config.username}: ${data.totalContributions} contributions, ${data.repos} repos.`);
