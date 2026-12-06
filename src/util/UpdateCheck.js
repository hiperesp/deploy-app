const kSetStatus = Symbol("setStatus");

const kUpdateStatus = Symbol("updateStatus");
const kUpdateMessage   = Symbol("updateMessage");
const kUpdateNotesUrl  = Symbol("updateNotesUrl");

const UPDATE_STATUS = {
    CHECKING: "CHECKING",
    UP_TO_DATE: "UP_TO_DATE",
    OUT_OF_DATE: "OUT_OF_DATE",
    ERROR: "ERROR",
    UNAVAILABLE: "UNAVAILABLE"
}

// Cache compartilhado por repositório+ref+rev: antes cada app fazia um fetch
// na API do GitHub a cada refresh, sem timeout e sem await. Agora o resultado
// é reutilizado por 1h e o fetch tem timeout de 10s.
const updateCheckCache = new Map();
const UPDATE_CHECK_CACHE_TTL_MS = 60 * 60 * 1000;
const UPDATE_CHECK_TIMEOUT_MS = 10 * 1000;

export default class UpdateCheck {
    [kUpdateStatus] = null;
    [kUpdateMessage] = null;
    [kUpdateNotesUrl]  = null;

    async check(appEnvironment) {
        if(!appEnvironment.DEPLOY_APP_GIT || !appEnvironment.GIT_REV) {
            return this[kSetStatus](UPDATE_STATUS.UNAVAILABLE, "We can't check for updates because the environment variable DEPLOY_APP_GIT is not set.");
        }

        const gitConfig = JSON.parse(appEnvironment.DEPLOY_APP_GIT);
        const gitRepo = gitConfig.REPO;
        const gitRef = gitConfig.REF;
        const currentGitRef = appEnvironment.GIT_REV;

        if(!gitRepo || !gitRef) {
            return this[kSetStatus](UPDATE_STATUS.UNAVAILABLE, "We can't check for updates because the environment variable DEPLOY_APP_GIT is not set correctly.");
        }

        const httpsClone = (function() {
            const httpsCloneUrlTest = (function() {
                const sshMatch = gitRepo.match(/^git@(.+):(.+)/);
                if(sshMatch) {
                    return `https://${sshMatch[1]}/${sshMatch[2]}`;
                }
                return gitRepo;
            })();
            try {
                new URL(httpsCloneUrlTest);
            } catch(e) {
                return null;
            }
            return httpsCloneUrlTest;
        })();

        if(!httpsClone) {
            return this[kSetStatus](UPDATE_STATUS.UNAVAILABLE, "We can't check for updates because the environment variable DEPLOY_APP_GIT is not set correctly.");
        }

        // Reutiliza o resultado em cache para o mesmo repo/ref/rev.
        const cacheKey = `${gitRepo}@${gitRef}@${currentGitRef}`;
        const cached = updateCheckCache.get(cacheKey);
        if(cached && Date.now() - cached.time < UPDATE_CHECK_CACHE_TTL_MS) {
            return this[kSetStatus](cached.status, cached.message, cached.notes);
        }
        const cacheResult = (status, message, notes = null) => {
            updateCheckCache.set(cacheKey, { status, message, notes, time: Date.now() });
            return this[kSetStatus](status, message, notes);
        };

        this[kSetStatus](UPDATE_STATUS.CHECKING, "Checking for updates...");

        const httpsCloneUrl = new URL(httpsClone);

        switch(httpsCloneUrl.hostname) {

            case "github.com":
                const httpsClonePathnameParts = httpsCloneUrl.pathname.replace(/\.git$/, "").split("/");
                const githubUsername = httpsClonePathnameParts[1];
                const githubRepo = httpsClonePathnameParts[2];

                try {
                    const controller = new AbortController();
                    const timeout = setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS);
                    const response = await fetch(`https://api.github.com/repos/${githubUsername}/${githubRepo}/compare/${currentGitRef}...${gitRef}`, { headers: { "Accept": "application/vnd.github.v3+json" }, signal: controller.signal });
                    clearTimeout(timeout);
                    if(!response.ok) return cacheResult(UPDATE_STATUS.ERROR, `We can't check for updates because the GitHub API returned an error: ${response.status} ${response.statusText}`);

                    const responseJson = await response.json();

                    switch(responseJson.status) {
                        case "identical":
                            return cacheResult(UPDATE_STATUS.UP_TO_DATE, "You are running the latest version.");
                        default:
                            const notes = responseJson.html_url;
                            return cacheResult(UPDATE_STATUS.OUT_OF_DATE, `There is a new update available.`, notes);
                    }
                } catch(e) {
                    return cacheResult(UPDATE_STATUS.ERROR, `We can't check for updates because the GitHub API returned an error: ${e.message}`);
                }
            default:
                return this[kSetStatus](UPDATE_STATUS.UNAVAILABLE, "We can't check for updates because the repository is not hosted in GitHub.");
        }
    }

    [kSetStatus](status, message, notes = null) {
        const inconclusiveStatuses = [ null, UPDATE_STATUS.CHECKING, UPDATE_STATUS.UNAVAILABLE, UPDATE_STATUS.ERROR ];

        const currentStatusIsInconclusive = inconclusiveStatuses.includes(this[kUpdateStatus]);
        const newStatusIsInconclusive = inconclusiveStatuses.includes(status);

        if(newStatusIsInconclusive && !currentStatusIsInconclusive) {
            return;
        }

        this[kUpdateStatus] = status;
        this[kUpdateMessage] = message;
        this[kUpdateNotesUrl] = notes;
    }

    get status() {
        return this[kUpdateStatus];
    }
    get message() {
        return this[kUpdateMessage];
    }
    get notes() {
        return this[kUpdateNotesUrl];
    }

    toJson() {
        return {
            status: this.status,
            message: this.message,
            notes: this.notes,
        }
    }

}