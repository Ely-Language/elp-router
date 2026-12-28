import fs from 'node:fs/promises';

const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error('GITHUB_TOKEN is required');

const API = 'https://api.github.com';

const apiHeaders = {
    Authorization: `Bearer ${TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'elp-registry-scanner',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(url) {
    for (let attempt = 1; attempt <= 3; attempt++) {
        const res = await fetch(url, { headers: apiHeaders });

        if (res.ok) {
            return await res.json();
        }

        if (res.status === 403 || res.status === 429) {
            const retryAfter = Number(res.headers.get('retry-after')) || attempt * 30;
            console.warn(`Rate limit (${res.status}), sleeping ${retryAfter}s...`);
            await sleep(retryAfter * 1000);
            continue;
        }

        if (res.status === 404) return null;

        throw new Error(`GitHub API ${res.status} ${res.statusText}: ${url}`);
    }

    throw new Error(`Failed after retries: ${url}`);
}

async function rawText(url) {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.text();
}

function parseSemver(tag) {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(tag);
    if (!m) return null;
    return {
        major: Number(m[1]),
        minor: Number(m[2]),
        patch: Number(m[3]),
        pre: m[4] || '',
    };
}

function compareSemver(a, b) {
    if (a.major !== b.major) return a.major - b.major;
    if (a.minor !== b.minor) return a.minor - b.minor;
    if (a.patch !== b.patch) return a.patch - b.patch;
    if (a.pre === b.pre) return 0;
    if (!a.pre) return 1;
    if (!b.pre) return -1;
    return a.pre < b.pre ? -1 : 1;
}

async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let i = 0;

    async function worker() {
        while (i < items.length) {
            const idx = i++;
            results[idx] = await fn(items[idx]);
        }
    }

    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, worker)
    );

    return results;
}

async function loadJson(file, fallback) {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
        return fallback;
    }
}

const blocklist = await loadJson('blocklist.json', {
    blocked: [],
    blockedNames: [],
});

const existingNames = await loadJson('names.json', {});

const blockedRepos = new Set(
    (blocklist.blocked || []).map((x) =>
        String(x.repository || '').replace(/\.git$/, '').toLowerCase()
    )
);

const blockedNames = new Set(blocklist.blockedNames || []);

// Search by topic. Max: 1000 results = 10 pages
const foundRepos = [];

for (let page = 1; page <= 10; page++) {
    const data = await gh(
        `${API}/search/repositories?q=topic:ely-package&per_page=100&page=${page}&sort=created&order=asc`
    );

    if (!data?.items?.length) break;

    foundRepos.push(...data.items);

    if (data.items.length < 100) break;
}

const uniqueRepos = [
    ...new Map(foundRepos.map((r) => [r.full_name, r])).values(),
].filter((r) => !blockedRepos.has(r.html_url.toLowerCase()));

console.log(`Found ${uniqueRepos.length} repositories`);

const packages = {};

await mapLimit(uniqueRepos, 5, async (repo) => {
    const full = repo.full_name;

    // by tags
    const tags = [];

    for (let page = 1; page <= 10; page++) {
        const data = await gh(
            `${API}/repos/${full}/tags?per_page=100&page=${page}`
        );

        if (!data?.length) break;

        tags.push(...data);

        if (data.length < 100) break;
    }

    const versions = [];
    const seenVersions = new Set();
    const manifestByVersion = {};

    for (const tag of tags) {
        const parsedTag = parseSemver(tag.name);
        if (!parsedTag) continue;

        const moduleUrl =
            `https://raw.githubusercontent.com/${full}/${tag.name}/module.json`;

        const text = await rawText(moduleUrl);
        if (!text) continue;

        let mf;
        try {
            mf = JSON.parse(text);
        } catch {
            continue;
        }

        if (!mf || typeof mf !== 'object') continue;
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(mf.name || '')) continue;

        const manifestVersion = String(mf.version || '');
        const parsedManifest = parseSemver(manifestVersion);
        if (!parsedManifest) continue;

        const tagVersion = tag.name.replace(/^v/, '');
        if (manifestVersion !== tagVersion) continue;

        if (seenVersions.has(manifestVersion)) continue;
        seenVersions.add(manifestVersion);

        versions.push({
            version: manifestVersion,
            tag: tag.name,
            commit: tag.commit.sha,
            requirements: mf.requirements || {},
        });

        manifestByVersion[manifestVersion] = mf;
    }

    if (!versions.length) return;

    versions.sort((a, b) =>
        compareSemver(parseSemver(a.version), parseSemver(b.version))
    );

    const latest = versions[versions.length - 1];
    const latestMf = manifestByVersion[latest.version] || {};

    packages[repo.html_url] = {
        name: latestMf.name || repo.name,
        description: latestMf.description || repo.description || '',
        license: latestMf.license || '',
        repository: repo.html_url,
        createdAt: repo.created_at,
        versions,
    };

    console.log(`Indexed ${full}: ${versions.length} version(s)`);
});

const names = {};

for (const [name, url] of Object.entries(existingNames)) {
    if (packages[url]) {
        names[name] = url;
    }
}

const orderedUrls = Object.keys(packages).sort((a, b) => {
    const ca = packages[a].createdAt || '';
    const cb = packages[b].createdAt || '';
    if (ca !== cb) return ca < cb ? -1 : 1;
    return a < b ? -1 : 1;
});

for (const url of orderedUrls) {
    const bare = packages[url].name;

    if (blockedNames.has(bare)) continue;

    if (!names[bare]) {
        names[bare] = url;
    } else if (names[bare] !== url) {
        console.warn(
            `Name conflict: '${bare}' already claimed by ${names[bare]}, ` +
            `${url} is available as @owner/name only`
        );
    }
}

// files writing
const index = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    names,
    packages,
};

await fs.writeFile('names.json', JSON.stringify(names, null, 2) + '\n');
await fs.writeFile('index.json', JSON.stringify(index, null, 2) + '\n');

console.log('Registry updated');