# research-hosts — hosted macOS build services, read 2026-12-27 (UTC)

Method: pages fetched with `curl -sSL` into /tmp/p2a1/ on 2026-12-27; quotes are verbatim from the fetched bytes unless marked "(paraphrase, not verified verbatim)". No account was created, nothing signed in, nothing downloaded from Apple.
Requirement under test: Xcode 27.0+ (Capacitor 9.2.1), Node 24, SPM, simulator build, unsigned; source = public repo https://github.com/lastmanupinc-hub/aergane, app at projects/fishifry/app; owner's GitHub account locked (billing).

## 1. Codemagic

- Xcode 27: YES. Docs index https://docs.codemagic.io/llms.txt lists: "Xcode 27.3.x (edge)", "Xcode 27.2.x (default)", "Xcode 27.1.x", "Xcode 27.0.x", "Xcode 26.6.x" ... "Xcode 26.0.x", "Xcode 16.4.x" ... "Xcode 16.0.x".
  - https://docs.codemagic.io/specs-macos/xcode-27-2.md : "System version `macOS 27.2 (26B123)`"; "27.2 (27B52) `/Applications/Xcode-27.2.app`, also selected when specifying `latest` in Xcode version settings"; preinstalled "node `26.13.0`", "npm `11.20.0`".
  - https://docs.codemagic.io/specs-macos/xcode-27-3.md : "27.3 (27C47) `/Applications/Xcode-27.3.app`, also selected when specifying `edge` in Xcode version settings".
  - https://docs.codemagic.io/specs-macos/xcode-27-0.md : "27.0 (27A266a) `/Applications/Xcode-27.0.app`".
  - https://docs.codemagic.io/specs/xcode-update-policy.md : "Codemagic uses two aliases for Xcode versions -- `latest` and `edge`. `latest` points to the latest *release* version of Xcode."
- Account / sign-up (https://docs.codemagic.io/getting-started/signup.md): "You can sign up for Codemagic using a [GitHub](https://github.com/), [Bitbucket](https://bitbucket.org/) or [GitLab](https://about.gitlab.com/) account, or by using your email address."
  - Email sign-up exists: "Enter your email address and name and click **Create your account** to get started. Codemagic will then send a six-character authentication key to the provided email address."
  - GitHub NOT required to sign up.
- Free allowance (https://docs.codemagic.io/billing/pricing.md): "Individuals receive **250 free minutes** per month on macOS M2 machines on a personal account. These 250 free minutes are **reset on the 1st of each month**. Free minutes are not available if you are using a Team."
  - https://codemagic.io/pricing/ : "Individuals get 250 free build minutes per month. For faster machines or teams, pay as you go or pick a fixed plan."
  - (The figure today is 250, not 500.)
  - Card: a sentence saying a card is / is not required for the free plan was not found on https://codemagic.io/pricing/ or https://docs.codemagic.io/billing/pricing.md. The docs say billing is optional: "You can enable billing on personal accounts and pay for any additional minutes you want to use. You will still have **250 free build minutes** on macOS M2 VM."
  - Instance restriction (https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started.md): "**Note:** Instance types `mac_mini_m4`, `linux_x2`, `linux_x4`, and `windows_x2` are only available for teams and users with [billing enabled](../billing/billing/)." => free plan = `mac_mini_m2`.
- Public repo without the GitHub App: YES (https://docs.codemagic.io/getting-started/adding-apps.md):
  - GitHub integration path needs the app: "Adding apps from GitHub requires authorizing Codemagic and installing the Codemagic CI/CD GitHub App to a GitHub account or an organization to be able to load the repositories."
  - Alternative: "Apps that cannot be added via a repository integration can be cloned from a URL. Authentication for private repositories can be set up via HTTPS or SSH."
  - "## Connecting repository via HTTP/HTTPS" / "2. Select **HTTPS/SSH** and click **Next: Select repository**." / "3. Enter the **Repository URL** for **cloning** the repository. ... Usually, the URL is in this format: `https://example.com/path/to/repository.git`." / "4. If the repository is private, then enter your **Username** and **Password**, or **Username** and [**Personal access token**](...) if it's a GitHub repository. In the case of a public repository, select **Public repository**."
  - Without a webhook builds are started manually: "Builds can also be started manually by clicking **Start new build** in Codemagic and selecting the branch and workflow to build in the **Specify build configuration** popup." and "If no events are defined, you can start builds only manually."
- Config file (https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started.md): "The name of the file must be `codemagic.yaml` and it must be located in the root directory of the repository."
- Syntax (all from the same page unless noted):
  - Machine: "`instance_type: mac_mini_m2`   # machine instance type"; table: "`mac_mini_m2` | Apple silicon M2 Mac mini", "`mac_mini_m4` | Apple silicon M4 Mac mini".
  - Duration: "max_build_duration: 60       # build duration in minutes (min 1, max 120)".
  - Versions block, verbatim:
    ```yaml
    environment:
      flutter: stable   # Define the channel name, version (e.g. v1.13.4), or fvm for Flutter Version Management
      xcode: latest     # Define latest, edge or version (e.g. 11.2)
      ubuntu: 24.04     # Define the OS version for Linux builds (e.g. 24.04)
      cocoapods: default # Define default or version
      node: lts         # Define default, latest, current, lts, carbon (or another stream), nightly or version
      npm: default      # Define default, latest, next, lts or version
    ```
    "**Note:** The Xcode version defines type of macOS build machine used for the build (even if you're building Android)."
  - Node 24: Codemagic's own Capacitor sample uses `node: 24` (see below).
  - Working directory, verbatim: "You may select a working directory globally for the entire workflow or individual scripts only. If not specified, the global working directory defaults to the directory where the repository is cloned (`/Users/builder/clone`)." Example keys: workflow-level `working_directory: mobile`; step-level `working_directory: mobile/ios`. "Working directory paths are relative to the repository clone directory".
  - Scripts, verbatim:
    ```yaml
    scripts:
      - echo "single line script"
      - name: Flutter test
        script: flutter test
        ignore_failure: true
    ```
  - Artifacts: "All paths are relative to the clone directory, but absolute paths are supported as well." Example line: "- subfolder_name/build/**/outputs/apk/**/*.apk    # relative path for a project in subfolder". (So with `working_directory: projects/fishifry/app`, artifact patterns still start at the clone root: `projects/fishifry/app/out/App-simulator.zip`.)
  - Codemagic's own unsigned Capacitor SPM simulator workflow, verbatim from https://docs.codemagic.io/yaml-code-signing/ios-simulator-builds.md ("Capacitor projects created with Capacitor 8 or later use Swift Package Manager, so build the Xcode project directly. There's no workspace and no `pod install` step."):
    ```yaml
    workflows:
      capacitor-ios-simulator:
        name: Capacitor iOS simulator build
        max_build_duration: 60
        instance_type: mac_mini_m2
        environment:
          node: 24
          xcode: latest
        scripts:
          - name: Install npm dependencies
            script: npm ci
          - name: Build the web app into webDir
            script: npm run build
          - name: Copy web assets and update native plugins
            script: npx cap sync ios
          - name: Build the .app for iOS Simulator
            script: | 
              xcodebuild -project ios/App/App.xcodeproj -scheme App \
                -configuration Debug -sdk iphonesimulator \
                -destination 'generic/platform=iOS Simulator' \
                -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
              mkdir -p out
              ditto -c -k --sequesterRsrc --keepParent \
                build/Build/Products/Debug-iphonesimulator/App.app out/App-simulator.zip
        artifacts:
          - out/App-simulator.zip
    ```
  - Not in the docs sample, to add for this repo: `working_directory: projects/fishifry/app` at workflow level, and prefix the artifact path with `projects/fishifry/app/`. Pin `xcode: 27.2` (or `latest`, which today = 27.2) per the "version (e.g. 11.2)" form.

## 2. Bitrise

- Xcode 27: YES. https://bitrise.io/stacks lists (stable and "with edge updates"): "Xcode 27.3", "Xcode 27.2", "Xcode 27.1", "Xcode 27.0", "Xcode 26.6" ... "Xcode 26.0", "Xcode 16.4" ... "Xcode 16.0". Stack IDs present in https://stacks.bitrise.io/stack_reports/ : `osx-xcode-27.0.x`, `osx-xcode-27.0.x-edge`, `osx-xcode-27.1.x`, `osx-xcode-27.1.x-edge`, `osx-xcode-27.2.x`, `osx-xcode-27.2.x-edge`, `osx-xcode-27.3.x`, `osx-xcode-27.3.x-edge`.
- Sign-up (https://docs.bitrise.io/en/bitrise-platform/getting-started/signing-up-for-bitrise.html): "You can sign up for Bitrise either via an email address or by authenticating yourself with your GitHub, Bitbucket, GitLab, or Google account." Email sign-up exists; GitHub not required.
- Free allowance (https://bitrise.io/pricing FAQ): "The Hobby plan is free, with 500 build minutes a month on Linux or macOS, 1 private app, and unlimited public apps. It also includes Pipelines, unlimited workflow steps, 1 free on-prem runner, and unlimited team members." / "On our Hobby plan, your build times out at 90 minutes".
- Card: REQUIRED. https://bitrise.io/pricing : "To keep usage fair for everyone, you’ll need to verify a credit card. You won’t be charged unless you turn on Pay-As-You-Go."
  - https://docs.bitrise.io/llms-full.txt ("Getting started"): "After signing up, you can explore Bitrise but you can't start CI builds. You can add new projects and CI configurations but you won’t be able to start more builds without either our 30-day trial or a Pro subscription." / "To start the 30-day trial, you need to provide credit card details:" / "Your card will be charged $0.01 during the verification process and the transaction will be voided immediately after the process completes".
- Public repo by URL: YES per the Add CI config wizard (https://docs.bitrise.io/llms-full.txt, "Adding your first CI project"): "- **Add URL manually**: enter the repository URL directly." / "This step is only required if you are not using the GitHub App and your repository is connected via an SSH URL. Repositories connected via HTTPS URLs do not require SSH key configuration." / "If you added a URL manually, type the branch name directly." / "You can, of course, use an HTTPS URL to access your remote repository, too: in that case, you will not set an SSH key for your project. We only recommend using HTTPS URLs for public projects (open source projects)."
- Config file: `bitrise.yml` — "- A `bitrise.yml` file in the root of your repository." (or stored on bitrise.io and edited in the Workflow Editor). Base content from docs: `format_version: '26'`, `default_step_lib_source: https://github.com/bitrise-io/bitrise-steplib.git`, `workflows: test: steps: - script@1.1.3: inputs: - content: echo "Hello ${MY_NAME}!"`.
- Stack / machine keys (docs.bitrise.io llms-full.txt, "Setting the stack"): `workflows: deploy: meta: bitrise.io: stack: <stack-id>` and `machine_type_id: <machine-id>`; machine IDs table includes `g2.mac.medium`, `g2.mac.large`, `g2.mac.x-large`. Steps seen in docs samples: `git-clone@8: {}`, `script@1:`, `deploy-to-bitrise-io@2: {}`.
- Node 24 / working-directory keys: not extracted (service needs a card, so not driven further). 
- Verdict: closed without a payment card (owner decision).

## 3. GitLab.com hosted runners on macOS

- Xcode 27: YES. https://docs.gitlab.com/ci/runners/hosted_runners/macos/ image table: "macos-15-xcode-16" (deprecated), "macos-26-xcode-26" (GA), "macos-27-xcode-27" (GA). "If no image is specified, the macOS runner uses macos-27-xcode-27 ."
- Tier gate (same page): "Tier : Premium, Ultimate" / "Offering : GitLab.com" / "Status : Beta" / "Hosted runners on macOS are in beta and available for open source programs and customers in Premium and Ultimate plans." => NOT on the Free tier.
- Free allowance for macOS: none on Free tier. https://docs.gitlab.com/ci/pipelines/compute_minutes/ : "Free tier namespaces receive 400 compute minutes per month." Cost-factor table on the same page: "macOS M1 / medium / 6 (Beta)", "macOS M2 Pro / large / 12 (Beta)".
- Routes in:
  - Ultimate trial (https://docs.gitlab.com/subscriptions/free_trials/): "You can get a trial license for the GitLab Ultimate tier." / "During the trial period, you have access to nearly all Ultimate features." / "A trial license for Ultimate is valid for 30 days." / "Go to https://gitlab.com/-/trial_registrations/new ." Whether trial namespaces may use macOS runners: not found on https://docs.gitlab.com/subscriptions/free_trials/ nor on the macOS runner page (UNVERIFIED).
  - Open Source Program (https://about.gitlab.com/solutions/open-source/join/): "Enroll in the GitLab for Open Source Program and receive features of GitLab Ultimate , self-managed or SaaS, including 50,000 compute minutes calculated at a program-specific cost factor ." Requirements: "Every project in your namespace must be published under an OSI-approved open source license ." / "Note that personal namespaces are not eligible for licensing." Application form + review, not instant.
- Sign-up / card: https://docs.gitlab.com/security/identity_verification/ : "three stages of verification to create a user account:" "All users - Email verification." "Medium-risk users - Phone number verification." "High-risk users - Credit card verification." Sign-up methods offered on https://gitlab.com/users/sign_up : not extracted (page fetched 200 but JS form); GitHub is not required by the docs quoted.
- Public GitHub repo without GitHub OAuth: YES as an import — https://docs.gitlab.com/user/project/import/repo_by_url/ : "Tier : Free, Premium, Ultimate", "Enter a Git repository URL ." (one-time import). CI/CD for external repositories with mirroring (https://docs.gitlab.com/ci/ci_cd_for_external_repos/): "Tier : Premium, Ultimate", "Select GitHub or Repository by URL ."
- Config file: `.gitlab-ci.yml` at repository root. Syntax from the macOS runner page, verbatim (whitespace as rendered in docs):
  ```yaml
  build:
    tags:
      - saas-macos-medium-m1
    image: macos-27-xcode-27
    variables:
      DEVELOPER_DIR: /Applications/Xcode-27.2.0.app/Contents/Developer
    script:
      - xcodebuild -version
  ```
  Runner tags: "saas-macos-medium-m1" (4 vCPU, 8 GB, 50 GB), "saas-macos-large-m2pro" (6 vCPU, 16 GB, 50 GB). "To always use the newest installed version of an Xcode major release, use the /Applications/Xcode-<major>.app/Contents/Developer path."
- Verdict: no free macOS allowance; closed unless a Premium/Ultimate subscription, an Ultimate trial (macOS runner access on trial unverified), or Open Source Program approval.

## 4. CircleCI

- Xcode 27: YES. https://circleci.com/docs/guides/execute/using-macos/ "Supported Xcode versions for Apple silicon": config "27.3" = "Xcode 27.3 (27C47)", "27.2" = "Xcode 27.2 (27B52)", "27.1" = "Xcode 27.1 (27A9275)", "27.0" = "Xcode 27.0 (27A266a)", then "Xcode 26.6 (17F113)", "Xcode 26.5 (17F42)", "Xcode 26.4.1 (17E202)", "Xcode 16.4 (16F6)", "Xcode 15.4 (15F31d)". macOS version column for the 27.x rows reads "26.6.2". Resource classes: "m4pro.medium" (6 @ 4.51 GHz, 28GB), "m4pro.large" (12 @ 4.51 GHz, 56GB).
- Free plan (https://circleci.com/pricing/): "Free" / "All our premium features. For free." / "No credit card required." / "Up to 6,000 build minutes" / "Number of build minutes when using a small Docker resource class" / "Docker, Windows, Linux, Arm, macOS, self-hosted runners" / "30,000 free credits/month". Resource table, "macOS VM": "M4 Pro Medium" Free=Yes, Performance=Yes, Scale=Yes; "M4 Pro Large" Free="—".
  - Cost (https://circleci.com/product/features/resource-classes/): "macOS VM" "M4 Pro Medium" "6 CPU" "28 GB RAM" "200 credits/min"; "M4 Pro Large" "400 credits/min". Derived (my arithmetic, not a quote): 30,000 / 200 = 150 macOS minutes per month on the Free plan.
  - "Credits on the Free plan expire after a month and do not roll over."
- Card: not required ("No credit card required.").
- Sign-up (https://circleci.com/docs/guides/getting-started/first-steps/): "If you want to build mainly GitHub , GitLab , Cursor Origin , or Forgejo projects, sign up with your email address to create an account." / "Enter your email address and create a password." / "Verify your email address." Email sign-up exists; GitHub login not required.
- Public repo by URL: NOT FOUND. https://circleci.com/docs/guides/getting-started/create-project/ lists providers "GitHub", "GitHub Enterprise Server", "GitLab Cloud", "GitLab self-managed", "Cursor Origin", "Forgejo"; for GitHub: "First time connecting GitHub Cloud? Select the GitHub Cloud tile to get set up. CircleCI redirects you to GitHub, where you install and authorise the CircleCI GitHub App. ... An organization administrator, or someone with admin access to a repository in your org, can complete this one-time authorization." For GitLab: "First GitLab project? Selecting the GitLab Cloud tile redirects you to GitLab to authorise the integration." No "repository by URL" option on that page.
  - Consequence: needs the CircleCI GitHub App on the (locked) GitHub account/org, OR a mirror on GitLab.com (free import by URL, see section 3) connected to CircleCI. Inference (not a doc quote): a config held in the mirror could also `git clone` the public GitHub URL in a `run` step.
- Config file: `.circleci/config.yml` (page quote: "to opt-in to newer macOS environments by setting the xcode key in your .circleci/config.yml file").
- Syntax, verbatim keys from https://circleci.com/docs/guides/execute/using-macos/ and https://circleci.com/docs/reference/configuration-reference/ :
  ```yaml
  jobs:
    build:
      macos:
        xcode: 27.1.0
      resource_class: m4pro.medium
      steps:
        # Commands will execute in macOS container
        # with Xcode 27.1.0 installed
        - run: xcodebuild -version
  ```
  - Job-level `working_directory`: "The directory where steps run. CircleCI interprets this as an absolute path. Default: ~/project (where project is a literal string, not your specific project name)."
  - Step-level `working_directory` (inside `run`): "The directory where this step runs. CircleCI interprets this relative to the working_directory of the job. (default: . )"
  - `checkout`: "A special step used to check out source code to the configured path (defaults to the working_directory )."
  - Shell steps: `- run:` with `name:` and `command:` (docs example: "- run : name : Build the Jekyll site command : bundle exec jekyll build ...").
  - Artifacts: `- store_artifacts:` with `path:` ("Directory in the primary container to save as job artifacts", required) and `destination:` (optional prefix).
  - Top line `version: 2.1` appears in the reference examples.
  - Node 24 on the macOS image: not extracted from the image manifest (manifest links are per image at https://circle-macos-docs.s3.amazonaws.com/image-manifest/v<N>/manifest.txt); UNVERIFIED which Node is preinstalled — plan on installing Node 24 in a `run` step.

## 5. Azure Pipelines (Microsoft-hosted macOS agents)

- Xcode 27: NO on the listed images. https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/hosted?view=azure-devops image table lists only: "macOS 26 Tahoe" (`macOS-latest OR macOS-26`), "macOS 15 Sequoia" (`macOS-15`), "macOS 14 Sonoma" (`macOS-14`). "The macOS 26 (Intel) Azure Pipelines hosted agent image is now generally available." / "The macOS 15 Sequoia ARM64 limited public preview has been paused."
  - Included-software file https://raw.githubusercontent.com/actions/runner-images/main/images/macos/macos-26-Readme.md Xcode table: "26.6 (default) | 17F113", "26.5", "26.4.1", "26.3", "26.2", "26.1.1", "26.0.1". Newest = Xcode 26.6. No 27.x row.
  - (Side fact, GitHub Actions only, not Azure: the same repo has https://raw.githubusercontent.com/actions/runner-images/main/images/macos/xcode-27-arm64-Readme.md — "# macOS 27", Xcode "27.3 | 27C47", "27.2 | 27B52", "27.1 (default) | 27A9275", "27.0 | 27A266a", "Node.js 24.24.0". Azure's hosted page does not list a macOS 27 image.)
- Free tier (same hosted page): "Private project: One free parallel job that can run for up to 60 minutes each time, until you use 1,800 minutes (30 hours) per month." / "Public projects are retired . You can no longer create new public projects. Existing public projects retain their current free parallelism grants until they convert to private in 2027."
  - https://learn.microsoft.com/en-us/azure/devops/pipelines/licensing/concurrent-jobs?view=azure-devops : "The self-hosted free tier is automatically granted, but you must enable the Microsoft-hosted free tier ." / "To receive the free grant of parallel jobs, link your Azure DevOps organization to a valid Azure subscription. Set up billing for your organization to link an Azure subscription. Once you configure billing, the free grant automatically applies to private projects in the organization." (The old request form for public projects is not mentioned on the page; public projects are retired.)
- Sign-up (https://learn.microsoft.com/en-us/azure/devops/user-guide/sign-up-invite-teammates?view=azure-devops): "A Microsoft account (work, school, or personal) or a GitHub account ." Microsoft account suffices; an Azure subscription (billing) is needed for the free grant. Card for the Azure subscription: not read today (UNVERIFIED).
- Repo source / config file: `azure-pipelines.yml`; "YAML pipelines only work with certain version control systems." (https://learn.microsoft.com/en-us/azure/devops/pipelines/repos/?view=azure-devops). Not driven further.
- Verdict: closed — newest Xcode on the hosted macOS images is 26.6.

## 6. Xcode Cloud (Apple)

- Xcode 27: version list is not published on a public docs page; docs say the workflow "Uses the latest released macOS and Xcode versions for its temporary build environment" and "navigate to the workflow’s Environment section, and choose from available Xcode and macOS versions." (https://developer.apple.com/documentation/xcode/configuring-your-first-xcode-cloud-workflow , https://developer.apple.com/documentation/xcode/xcode-cloud-workflow-reference ; text read from the JSON at https://developer.apple.com/tutorials/data/documentation/xcode/<slug>.json). An explicit "Xcode 27" string: not found on those pages.
- Account: https://developer.apple.com/xcode-cloud/ : "Xcode Cloud requires Apple Developer Program membership." / "25 compute hours/month" "Included with Apple Developer Program membership" / "100 compute hours/month US$49.99/month".
  - https://developer.apple.com/xcode-cloud/get-started/ : "To use Xcode Cloud, you’ll need Xcode 15.0 or later and membership in the Apple Developer Program. Get started by configuring a workflow in Xcode. This can be done by the Account Holder, an Admin, or an App Manager." / "You’ll get 25 compute hours per month for free."
  - Price of the membership itself: not read today.
- Blocking requirement: "You need to use Xcode to initially configure your project or workspace to use Xcode Cloud." (workflow reference) / "You need to configure your first Xcode Cloud workflow in Xcode." (configuring-your-first-xcode-cloud-workflow). => needs a Mac with Xcode first, plus an Apple account (owner).
- Repo access: "On the “Grant Access to Your Source Code” sheet, click Grant Access and let Xcode guide you through your SCM provider’s native authorization flow." (https://developer.apple.com/documentation/xcode/source-code-management-setup) => needs the SCM provider's authorization (GitHub app on the locked account, or a mirror on another provider). The requirements page https://developer.apple.com/documentation/xcode/requirements-for-using-xcode-cloud returned HTTP 200 but JS-only shell; its JSON https://developer.apple.com/tutorials/data/documentation/xcode/requirements-for-using-xcode-cloud.json returned HTTP 404.
- Config: no YAML; workflows are stored in App Store Connect. Custom scripts: "Custom build scripts reside in a directory named `ci_scripts` that’s located in the same directory as your Xcode project or workspace" (`ci_post_clone.sh`, `ci_pre_xcodebuild.sh`, `ci_post_xcodebuild.sh` — the latter two names from memory of the same page's truncated sentence, UNVERIFIED verbatim) (https://developer.apple.com/documentation/xcode/writing-custom-build-scripts).
- Verdict: closed for now — needs paid Apple Developer Program membership AND a Mac with Xcode to create the first workflow.

## 7. Appcircle

- Xcode 27: YES. https://docs.appcircle.io/infrastructure/ios-build-infrastructure : "Our macOS runners have Xcode versions 27.3.x, 27.2.x, 27.1.x, 27.0.x, 26.6.x, 26.5.x, 26.4.x, 26.3.x, 26.2.x, 26.1.x, 26.0.x, 16.4.x, 16.3.x, 16.2.x, 16.1.x, 16.0.x, 15.4.x, 15.3.x, 15.2.x, 15.1.x" (sentence continues on the page). "The macOS Tahoe ( 26.6.2 ) stack carries the stable Xcode 27.0, 27.1, 27.2 and 27.3 together with Xcode 26.6." / "The default Node version stays Node 22 , with Node 24 available via the Install Node step."
- Free allowance (https://appcircle.io/pricing): "STARTER" "Always Free" "1 concurrent build" "30 minutes max build time per build" "20 builds per month". "The Starter Plan is designed for individuals who want to explore Appcircle with limited usage."
- Card: no statement found on https://appcircle.io/pricing (no "credit card" string on the page).
- Sign-up (https://docs.appcircle.io/account/my-account/sign-up-login): "For registration, click on the Sign up with Company E-mail button." / "You cannot use common and disposable email domains for registration; instead, please register using your company email account." / "The social login feature has been deprecated . Only previously registered users can use it." => email only, and NOT a common-domain (e.g. free webmail) address; GitHub login not available to new users.
- Public repo by URL: YES (https://docs.appcircle.io/build/manage-the-connections/connection-guides/connecting-to-public-repository): "Click on Connect via URL to connect a public repository." / "Enter the URL of your repository" / "Public connection refers to the HTTP(s) connection by Git Providers. SSH links in public repositories are not accepted." / "Since public repositories don't require any authentication or connection, the actions that can be taken with public repositories are limited. You will only have read-only access to the specified repository." / "Keep in mind that certain hook events will not work with a public connection."
- Config: no in-repo YAML found on https://docs.appcircle.io/workflows (no "yaml"/"yml" string on that page); builds are configured as Build Profile workflows in the web UI with steps: "Git Clone", "Install Node" (variable `$AC_SELECTED_NODE_VERSION`; "This step takes only the Node version variable. You can specify the version directly in the step if you wish."), "Custom Script", "Xcode Select", "Xcodebuild for iOS Simulator", "Export Build Artifacts" (step names from https://docs.appcircle.io/llms.txt). Ionic guide: https://docs.appcircle.io/build/platform-build-guides/building-ionic-projects-with-custom-scripts . Step input names for working directory: not extracted (UNVERIFIED).
- Verdict: open in principle (free, Xcode 27, public URL) but configuration is UI clicks by an account holder, and sign-up demands a company e-mail domain.

## 8. Semaphore (semaphore.io Cloud)

- Xcode 27: YES (27.0 only). https://docs.semaphore.io/reference/os-apple : "macOS Xcode 27" — "To use this operating system, use macos-xcode27 as the os_image . This OS can be paired with A2s Apple machine ." / "ProductVersion: 27.0" / "Xcode Installed versions: 26.6, 27.0 (default)" / "The default installed Xcode version is 27.0 ." / "Node.js: v24.14.1". Other images: "macos-xcode26", "(DEPRECATED) macOS Xcode 16", "(DEPRECATED) macOS Xcode 15".
- Free allowance (https://semaphore.io/pricing): "Get $15 free credits per month" "(≈ 2,000 Ubuntu x64 2-vCPU minutes). Credits can be used across available services." macOS price: "MacOS $0.09 /min 4vCPU". Derived (my arithmetic): $15 / $0.09 ≈ 166 macOS minutes per month.
- Card: https://docs.semaphore.io/getting-started/tour/sign-up : "You can test one of the paid plans (no credit card required) or sign up with a free plan forever."
- Sign-up: REQUIRES GitHub or Bitbucket. Same page: "To create your Semaphore account you need a GitHub or BitBucket account." / "Select one of the options: Signup with GitHub or Signup with BitBucket". No e-mail sign-up.
- Repo access: via GitHub App or OAuth app (https://docs.semaphore.io/using-semaphore/connect-github : "Semaphore accesses your GitHub repositories using the Semaphore GitHub App ."; https://docs.semaphore.io/using-semaphore/connect-github-oauth : "Public repositories : Semaphore can connect to all your public repositories via OAuth App"). Also connect-bitbucket / connect-gitlab pages exist. No "by URL" option found.
- Config file: `.semaphore/semaphore.yml` (https://docs.semaphore.io/reference/pipeline-yaml : "if your pipeline file is located in .semaphore/semaphore.yml").
- Syntax, verbatim from os-apple page (rendering inserts spaces around hyphens; actual values are `a2-standard-4`, `macos-xcode27`):
  ```yaml
  version: v1.0
  name: Initial Pipeline
  agent:
    machine:
      type: a2-standard-4
      os_image: macos-xcode27
  ```
  Blocks (pipeline-yaml reference): `blocks:` / `- name: Block A` / `task:` / `jobs:` / `- name: Job A` / `commands:` / `- checkout`. Artifacts (https://docs.semaphore.io/using-semaphore/artifacts): commands `artifact push job test.log`, `artifact push workflow app`. Working directory: plain `cd` in commands (no key extracted). Node: v24.14.1 preinstalled on macos-xcode27; `sem-version` usage not extracted.
- Verdict: free credits + Xcode 27.0, no card; but account creation needs a GitHub (locked — OAuth login with a billing-locked account untested) or Bitbucket account, and the repo must be reachable through a provider connection (Bitbucket mirror is the non-GitHub path).

## 9. Cirrus CI / Cirrus Runners / Tart

- Cirrus CI: SHUT DOWN. https://cirruslabs.org/ ("Cirrus Labs to join OpenAI"): "Cirrus CI will shut down effective Monday, June 1, 2026." `curl https://cirrus-ci.org/` today: "curl: (6) Could not resolve host: cirrus-ci.org" (HTTP 000); https://cirrus-ci.com/ also HTTP 000.
- Cirrus Runners (GitHub Actions runners): CLOSED to new customers. Same page: "We are no longer accepting new customers for Cirrus Runners but will continue supporting the service for existing customers through their existing contract periods." (https://cirrus-runners.app/ still shows "Fixed pricing of $150 per month per concurrent Cirrus Runner"; it is a GitHub Actions add-on, so it would need the locked GitHub account anyway.)
- Tart: a tool, not a host. https://tart.run/ : "Tart is a virtualization toolset to build, run and manage macOS and Linux VMs" (needs your own Apple Silicon Mac). https://cirruslabs.org/ : "In the coming weeks, we will relicense all of our source-available tools, including Tart , Vetu and Orchard under a more permissive license. We have also stopped charging licensing fees for them."
- Verdict: closed.

## 10. Rented Macs (each needs an account, a payment card and decisions by the owner; none has a free allowance)

### 10a. AWS EC2 Mac
- Commitment: https://aws.amazon.com/ec2/instance-types/mac/ : "Amazon EC2 Mac instances are available for purchase as Dedicated Hosts through the On-Demand and Savings Plans pricing models. Billing for EC2 Mac instances is per second with a 24-hour minimum allocation period to comply with the Apple macOS Software License Agreement." / "At the end of the 24-hour minimum allocation period, the host can be released at any time with no further commitment."
  - https://aws.amazon.com/ec2/dedicated-hosts/pricing/ : "Please note that On-Demand EC2 Mac Dedicated Hosts have a minimum host allocation and billing duration of 24 hours." Hourly prices: not present in the static HTML (JS-loaded table); not found.
- Xcode: NOT preinstalled. https://aws.amazon.com/ec2/instance-types/mac/faqs/ : "AWS provides base macOS AMIs without any prior Xcode IDE installation. You can install Xcode (and accept the EULA) just like you would on any other macOS system. You can install the latest Xcode IDE from the App Store, or earlier Xcode versions from the Apple Developer website." => needs an Apple ID and an Apple software download (forbidden to this agent; owner action).
- macOS versions: https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/macos-ami-overview.html lists "macOS Golden Gate (version 27) (Apple silicon Mac instances only)", "macOS Tahoe (version 26) (Apple silicon Mac instances only)"; release notes mention "Release of macOS Golden Gate 27.3", "Updated Command Line Tools to 27.3".
- Account: AWS account by the owner; card requirement not read today (UNVERIFIED).

### 10b. MacStadium (bare metal, Orka)
- https://www.macstadium.com/pricing : "Individual MacStadium bare metal subscriptions are available on a monthly basis with pre-payment on the first day of the calendar month." / "We accept major credit cards with payment due at the time of purchase." / "Because all of our Mac hardware is dedicated to one customer at a time, we do not offer free trials." / "Create a free MacStadium portal account to see our current inventory and get a price quote with our pricing calculator before you buy." Dollar prices: not shown on the page (behind portal account); not found. Orka: "Buy Orka in the AWS Marketplace" / contact sales.
- Xcode: "All Macs come with the latest version of macOS." — Xcode preinstall not stated on the page; not found.
- Minimum commitment: one month, prepaid.

### 10c. Scaleway Apple silicon (Mac mini)
- https://www.scaleway.com/en/pricing/apple-silicon/ and https://www.scaleway.com/en/mac-mini-m4/ : HTTP 403 (bot challenge page "Establishing a secure connection ..."). Prices not read; not found.
- Alternative official source, docs repo https://raw.githubusercontent.com/scaleway/docs-content/main/pages/apple-silicon/faq.mdx : "The minimum lease period for Apple silicon is 24 hours due to licensing restrictions. A Mac mini can only be deleted after this 24-hour minimum lease period." / "When you rent a Mac mini, it comes with a bare environment. The pre-installed tools on MacOS include:" "- The latest Xcode version compatible with the OS" / "Yes, you pay for your Mac mini as long as it is assigned to your account."
  - https://raw.githubusercontent.com/scaleway/docs-content/main/pages/apple-silicon/quickstart.mdx : "**No commitment:** You can terminate the subscription of your Mac mini at any time after the initial 24 hours, a mandatory period required by Apple's software license." / "If you choose a macOS version different from the default one, expect a delay of approximately 1 hour before the Mac mini becomes available."
  - Which macOS versions (27?) are offered: not listed in those files; not found. Xcode is preinstalled per the FAQ ("latest Xcode version compatible with the OS").
- Account: Scaleway account by the owner; card requirement not read today (UNVERIFIED).

### 10d. MacinCloud
- https://www.macincloud.com/ : "YOUR OWN CLOUD MAC" "FROM $29 /month"; "Managed Server Plan", "Dedicated Server Plan"; lists "Xcode, iOS Simulator, watchOS Simulator, Swift Playgrounds, and more". Plan details at https://checkout.macincloud.com/select/managed are JS-rendered (HTTP 200, no plan text in HTML); https://www.macincloud.com/pages/pricing returned HTTP 404. Xcode version list, minimum term, pay-as-you-go hourly terms: not found.
- Account + payment by the owner.

## 11. Buildkite (Mac hosted agents)

- Xcode 27: YES. https://buildkite.com/platform/pipelines/hosting-options/mac-hosted-agents/images/ : "Base image: Golden Gate 27.3 Xcode 27 macOS Golden Gate 27.3" / "Default Xcode 27" / versions "Xcode 27.3 27C47", "Xcode 27.2 27B52", "Xcode 27.1 27A9275", "Xcode 27 Default 27A266a", "Xcode 26.6"; Homebrew package "node 26.15.0" (Node 24 not preinstalled per that list; "mise" is listed).
  - https://buildkite.com/docs/pipelines/hosted-agents/macos : "New Buildkite organizations are pre-provisioned with the following macOS hosted queues, in addition to macos-medium and macos-large :" "macos-15-medium" "Sequoia (15)", "macos-26-medium" "Tahoe (26)", "macos-27-medium" "Golden Gate (27)". "Each of these queues uses the MACOS_ARM64_M4_6X28 (Medium) instance shape and pins its base image to the listed macOS version." / "New macOS hosted queues without an explicitly selected macOS or Xcode version default to macOS Tahoe (26.6) with Xcode 26.6." (=> must target `macos-27-medium`, not `macos-medium`.)
- Free allowance (https://buildkite.com/pricing/): Free Plan row "M4 Mac vCPU minutes Included M4 Mac hosted agent vCPU minutes per month." = "—" (none); Pro = "Pay-as-you-go Additional at per-minute rates". Free Plan: "Up to 2,000 Linux vCPU minutes per month". Trial: "Start Free or Pro with 30 days of the all-access trial. No credit card or commitment." / FAQ: "What is included in the All Access Trial? You get 30 days of access to Buildkite Pipelines, Test Suites, Package Registries, and Hosted Agents, plus a dedicated Developer Success Engineer to help you get started. No credit card is required, and you choose a plan only when the trial ends." Whether the trial's Hosted Agents include a quantity of Mac minutes: not stated on the page (UNVERIFIED).
- Card: "No credit card required" (trial).
- Sign-up (https://buildkite.com/signup): page shows "Sign up with GitHub", "Email", "Continue with Email →". Email sign-up exists.
- Public repo by URL: YES. https://buildkite.com/docs/pipelines/hosted-agents/code-access : "Public repositories" — "Buildkite does not require any special permissions to access public repositories." https://buildkite.com/docs/pipelines/getting-started : "Note: Use Git scope > Use remote URL to connect a Bitbucket, GitLab, or other GitHub account."
- Config file: "In the root of your repository, create a file named pipeline.yml in a .buildkite directory." => `.buildkite/pipeline.yml`.
- Syntax (docs render a space after the opening quote; real values have none):
  ```yaml
  agents:
    queue: "macos-27-medium"     # key form from defining-steps: agents: / queue: "something"
  steps:
    - label: ":hammer: Build"
      command: "echo 'Build placeholder'"
      key: build
      artifact_paths:
        - "logs/**/*"
  ```
  `command:` may be a list ("command : - "npm install" - "tests.sh""). Working directory key: not extracted (use `cd` in the command). Node 24: install in a command step (image ships node 26.15.0). Selecting a non-default Xcode inside the image: not found on the macOS hosted-agents page (default on the 27 image is Xcode 27.0, which satisfies "27.0+").
- Verdict: possible via the 30-day no-card trial (Mac minute quantity unverified); the permanent Free plan has no Mac minutes.

## 12. Other services (brief)

### 12a. GetMac (getmac.io) — found during search; NOT in the original list
- Xcode 27: YES on RC images. https://getmac.io/docs/runner-images/installed-tools : Xcode row per image — macOS 15 "16.4"; macOS 26 Legacy "26.4"; macOS 26 "26.6"; macOS 26 RC "27.2 (default), 27.1, 27.0, 26.6, 26.5, 26.4.1, 26.3, 26.2, 26.1, 16.4"; macOS 27 RC "27.3 (default), 27.2, 27.1, 27.0, 26.6, 16.4". https://getmac.io/docs/runner-images/workflow-labels : "To test against macOS 27 Golden Gate (27.2 with Xcode 27.2):" `runs-on: getmac-golden-gate-rc`; "To test against the Tahoe Release Candidate (26.6.2 with Xcode 27.2, and nine earlier Xcode versions):" `runs-on: getmac-tahoe-rc`. (The two pages disagree on the default Xcode of the macOS 27 RC image: 27.3 vs 27.2.)
- Free allowance: https://getmac.io/docs/billing/free-plan : "The Free plan lets you try GetMac without a credit card: 100 compute minutes and 1 virtual machine at a time , with no subscription." / "The Free plan is for running CI jobs: runners are created automatically for GitHub Actions, GitLab and Buildkite. Creating virtual machines yourself needs a paid plan." https://getmac.io/pricing : "Free" "$ 0 / month" "Includes 100 compute minutes per month" "Up to 1 concurrent virtual machine". Paid from "$ 11.99 / month" "Includes 1,000 compute minutes per month".
- Card: "No credit card required • 5-minute setup" (https://getmac.io/).
- Sign-up (https://getmac.io/dashboard): "Choose a sign-in method to continue to the dashboard" / "Continue with Google Continue with GitHub" / "Email" / "Continue with email". Email sign-in exists.
- How a build is driven: NOT a standalone CI. GitHub path: "Install our GitHub App" (needs the locked account). GitLab path (https://getmac.io/docs/gitlab-runners/getting-started): "The GetMac GitLab Executor is a custom GitLab Runner executor that enables your CI/CD jobs to run on ephemeral GetMac macOS virtual machines." Prerequisites: "Active GetMac account (free tier available)", "GetMac API key from the dashboard", "GitLab Runner installed on your machine"; "Register a new runner with your GitLab instance. When prompted for the executor type, select custom ." config.toml `[runners.custom]` with `config_exec = "getmac-gitlab-executor"`, env `GETMAC_CLOUD_API_KEY`, `GETMAC_CLOUD_PROJECT_ID`, `GETMAC_CLOUD_API_URL` (https://api.getmac.io/v1), `GETMAC_CLOUD_MACHINE_IMAGE` (default "macos-sequoia"), `GETMAC_CLOUD_MACHINE_TYPE` ("mac-m4-c4-m8"), `GETMAC_CLOUD_REGION` ("eu-central-ltu-1").
  - GitLab executor image table (https://getmac.io/docs/gitlab-runners/configuration) lists only "macos-sequoia", "macos-tahoe", "macos-tahoe-beta". An Xcode-27 image name for the GitLab executor: not found on that page (UNVERIFIED whether the RC images are selectable there).
  - Buildkite path also documented (https://getmac.io/docs/buildkite-runners/getting-started — not read).
  - This path = GitLab (or Buildkite) account + a GitLab Runner process kept running on some machine (e.g. the Linux host) + GetMac account. That is a long-running process on our side.
- Direct VM: https://getmac.io/docs/instances/creating-your-first-instance : "Note: Creating instances yourself is available on paid plans, the Open Source Plan and Enterprise plans . On the Free plan, runners are created automatically for your CI jobs."
- Verdict: open only as a runner backend behind a GitLab/Buildkite account; free minutes exist without card; Xcode 27 image on the GitLab executor unverified.

### 12b. Expo EAS Build
- Xcode 27: YES. https://docs.expo.dev/build-reference/infrastructure/ : images "macos-tahoe-26.6-xcode-27.2" ("Xcode 27.2 (27B52)"), "macos-tahoe-26.6-xcode-27.1 ( latest , sdk-58 )" ("Xcode 27.1 RC (27A9275)"), "macos-tahoe-26.6-xcode-27.0" ("Xcode 27.0 (27A266a)"), "macos-tahoe-26.5-xcode-26.6 ( sdk-57 )". "Note: If you do not provide image in eas.json , your build by default will use the auto alias."
- Free: https://expo.dev/pricing : "Up to 15 Android and 15 iOS builds", "Low-priority queue". https://docs.expo.dev/billing/plans/ : "Expo Services offers free access to a limited quantity of low-priority builds on Expo Build and free updates with Expo Update . These limits reset monthly." / "Free plan accounts cannot incur overage charges." Card requirement: no statement found.
- Sign-up (https://expo.dev/signup): "Email", "Continue with SSO", "Continue with Google", "Continue with GitHub". Email sign-up exists.
- Repo: build is submitted by EAS CLI from a local checkout (`eas build`), after `eas login` or `EXPO_TOKEN` (https://docs.expo.dev/build/setup/: "run `eas login` or to set `EXPO_TOKEN`"). No GitHub connection needed for that path (the CLI uploads the project; exact upload sentence not extracted — UNVERIFIED).
- Fit: https://docs.expo.dev/build/setup/ Prerequisites: "A React Native Android or iOS project" and "An Expo account" — "Expo Build is available to anyone with an Expo account, regardless of whether you pay for Expo Services or use the Free plan." A Capacitor (non-React-Native) project is not a documented input. Custom builds exist: "create directories and a file named .eas/build/hello-world.yml at the same level as eas.json" with `build: name: ... steps: - run: echo "Hello, world!"` and eas.json `"build": {"test": {"config": "test.yml"}}`; standard iOS path: "We're using Fastlane for building iOS projects... the fastlane gym command"; "Every build gets its own fresh macOS VM with all build tools installed there (Xcode, Fastlane, and so on)."
- Verdict: technically has Xcode 27 + free iOS builds + email sign-up + no GitHub; but documented only for React Native projects; whether a custom-build YAML can build a Capacitor project is UNVERIFIED (not stated in docs read).

### 12c. Ionic Appflow
- Xcode 27: YES on newest stack. https://ionic.io/docs/appflow/build-stacks : stack "macOS - 2026.11 - Apple silicon": Node.js "24.22.2", Xcode "27.2" (earlier stacks: Xcode 16.1, 16.4, 26.0, 26.2, 26.3).
- CLOSED to new customers. https://ionic.io/blog/important-announcement-the-future-of-ionics-commercial-products : "Today, we have discontinued new customer sales for all Ionic commercial products and services—including Ionic Appflow, Identity Vault, Portals, and all other paid components of the ecosystem." / "Appflow users : You’ll continue to have access through December 31, 2027 ."

### 12d. GitHub-Actions runner vendors (all need the workflow to run in GitHub Actions on the locked account => closed)
- Namespace (https://namespace.so/docs/reference/github-actions/runner-configuration as fetched): labels "nscloud-macos-goldengate-arm64-6x14" "macOS Golden Gate", "nscloud-macos-tahoe-arm64-6x14"; Xcode version list not found on that page. https://namespace.so/pricing : "30-day free trial of Compute, Devboxes, Github Runners, and more", "Get started No credit card required"; pricing.md: "Jobs that run on Windows or macOS consume minutes at a higher rate than jobs on Linux, they consume 2x and 10x the rate respectively." Namespace also has non-GitHub macOS compute (https://namespace.so/docs/architecture/compute/macos): "macOS instances run on Apple M4 Pro or M5 Max processors, delivering native Apple Silicon performance." / "Fast access to the latest Xcode and macOS versions" / `nsc vnc <instance-id>`; sign-in methods: sign-in page https://cloud.namespace.so/signin is JS-only (HTTP 200, no text) — not found. Whether the trial covers macOS instances started with `nsc` and which Xcode they carry: UNVERIFIED.
- WarpBuild (https://docs.warpbuild.com/ci/cloud-runners as fetched wb_mac.html): "The warp-macos-26-arm64-6x and warp-macos-26-arm64-12x runners additionally ship Xcode 27.0, Xcode 27.1, Xcode 27.2 and their simulator runtimes." / "XCODE_27_DEVELOPER_DIR points to Xcode 27.2, and the default Xcode is 26.6." Pricing page: "You can sign up without a credit card and add a payment method when you reach the free usage lim[it]". GitHub Actions only.
- Depot (https://depot.dev/docs/github-actions/runner-types as fetched depot_mac.html): labels "depot-macos-27 ( depot-macos-latest )", "depot-macos-26", "depot-macos-15"; Xcode list not found on page. Pricing: "START A 7-DAY TRIAL". Depot CI (https://depot.dev/docs/ci/overview): "GitHub Actions is the first syntax Depot CI supports"; "The interactive wizard helps you install our GitHub App"; "Run a workflow against your local working tree without pushing to GitHub first." (whether macOS + no GitHub App is possible: UNVERIFIED).
- Blacksmith (https://docs.blacksmith.sh/blacksmith-runners/overview): "Blacksmith supports macOS runners on Apple Silicon M4 chipsets (ARM64) for the following versions:" "macOS latest (macOS 26)", "macOS 27", "macOS 26", "macOS 15". GitHub App based. Xcode list not found.
- RunsOn (https://runs-on.com/runners/macos/ as fetched): "macOS runners are not yet supported by RunsOn, due to licensing constraints enforced by Apple". Closed.

### 12e. Travis CI
- Xcode 27: NO per docs page fetched (https://docs.travis-ci.com/user/reference/osx/): "Travis CI uses macOS 10.13 and Xcode 9.4.1 by default."; newest table row "osx_image: xcode14.2" "Xcode 14.2" "macOS 12.6". Plans page lists "35,000 Linux build credits per month"; no macOS free allowance found. Closed.

### 12f. TeamCity Cloud
- https://www.jetbrains.com/help/teamcity/cloud/jetbrains-hosted-agents.html : agent "macOS (Medium)"; software table "Xcode" "16.2". Xcode 27: not listed on that page. Closed.

### 12g. Harness Cloud
- https://developer.harness.io/docs/continuous-integration/use-ci/set-up-build-infrastructure/use-harness-cloud-build-infrastructure/ (as fetched harness.html): "Free plans get 2000 free Harness Cloud credits each month... Free plans require credit card validation to use Harness Cloud." / "To enable Windows and macOS for Harness Cloud, contact Harness Support ." Xcode versions not read. Closed (card + support request).

### 12h. Others named
- Buddy: https://buddy.works/docs/pipelines/runners/macos -> HTTP 404 (fetched twice). No other Buddy page fetched. Hosted macOS runner: not found.
- Flare.build: www.flare.build does not resolve (curl (6), HTTP 000).
- Rork (https://rork.com/): AI app generator, not a build host for an existing repo. "Is Rork free? Yes. The Free plan lets you design your app in Design mode, with no card needed. Building and publishing an app need a paid plan, and Starter is $20 a month." Irrelevant.
- fastlane: a tool, not a hosting service (no hosted offering looked up). Irrelevant.
- Tuist: docs list "Runners" / "CI providers" in navigation (https://docs.tuist.dev/en/guides/features/previews); not examined. UNVERIFIED/irrelevant.
- Ubicloud, BuildJet: not examined (GitHub Actions runner vendors by name; no page fetched).

## 13. Outcome table (as read 2026-12-27)

| Service | Xcode 27 | Free macOS allowance | Card | Sign-up without GitHub | Public repo by URL | Config | State |
|---|---|---|---|---|---|---|---|
| Codemagic | yes (27.0-27.3) | 250 min/month, mac_mini_m2, personal account | no statement found; billing optional | yes (email) | yes (HTTPS/SSH > Public repository) | `codemagic.yaml` at repo root | OPEN |
| Buildkite | yes (27.0-27.3, queue macos-27-medium) | none on Free plan; 30-day all-access trial | "No credit card is required" (trial) | yes (email) | yes (public repos need no permissions; remote URL) | `.buildkite/pipeline.yml` | OPEN for 30 days (Mac minute quantity unverified) |
| Appcircle | yes (27.0.x-27.3.x) | 20 builds/month, 30 min max per build | no statement found | yes, but company e-mail only | yes ("Connect via URL") | web UI workflow, no in-repo YAML found | OPEN with a non-common e-mail domain |
| CircleCI | yes (27.0-27.3) | 30,000 credits/month; M4 Pro Medium 200 credits/min | "No credit card required." | yes (email) | NO (GitHub App / GitLab / others) | `.circleci/config.yml` | needs GitLab mirror or GitHub App |
| Semaphore | yes (27.0) | $15 credits/month | no card | NO (GitHub or Bitbucket account needed) | no | `.semaphore/semaphore.yml` | needs Bitbucket account + mirror |
| GetMac | yes (RC images) | 100 min, CI runners only | no card | yes (email) | n/a (runner backend) | host CI's file | needs GitLab/Buildkite + own runner process |
| Expo EAS | yes (27.0-27.2) | 15 iOS builds/month, low priority | no statement found | yes (email) | n/a (CLI upload) | `eas.json` (+ `.eas/build/*.yml`) | documented for React Native projects only |
| Bitrise | yes | 500 min/month (Hobby) | REQUIRED | yes | yes | `bitrise.yml` | closed without card |
| GitLab.com | yes | not on Free tier (Premium/Ultimate/OSS program) | — | yes | import by URL | `.gitlab-ci.yml` | closed |
| Azure Pipelines | no (26.6) | — | — | — | — | `azure-pipelines.yml` | closed |
| Xcode Cloud | not read | 25 h/month with paid membership | paid membership | Apple ID | no | `ci_scripts/` | closed |
| Cirrus | — | — | — | — | — | — | shut down 2026-06-01 |
| Appflow | yes (27.2) | — | — | — | — | — | no new customers |
| Namespace / WarpBuild / Depot / Blacksmith | yes or macOS 27 labels | trials | varies | — | GitHub Actions only | `.github/workflows` | closed (locked GitHub) |
| RunsOn, Travis, TeamCity Cloud, Harness, Buddy, Flare, Rork | no / not found | — | — | — | — | — | closed / irrelevant |
| AWS EC2 Mac, MacStadium, Scaleway, MacinCloud | bring your own Xcode / unverified | none | paid | owner account | n/a (SSH) | n/a | paid, owner decision |

## 14. Unverified / not found (do not rely on these)

1. Codemagic: no sentence found stating that the free personal plan needs no payment card (only that billing is optional).
2. Codemagic: free-plan access to every Xcode 27 image on `mac_mini_m2` is inferred from the instance-type note; no sentence ties Xcode versions to plans.
3. GitLab: whether an Ultimate trial namespace can use the hosted macOS runners.
4. CircleCI: which Node version is preinstalled on the Xcode 27 images (manifest not read); the "150 macOS minutes" figure is derived (30,000 / 200), not quoted.
5. Xcode Cloud: Xcode versions offered (requirements page is JS-only; JSON 404); names of the two other ci_scripts files.
6. Appcircle: card requirement; absence of an in-repo YAML is "not found", not a stated fact.
7. Semaphore: "≈166 minutes" is derived ($15 / $0.09), not quoted.
8. Buildkite: Mac minutes available during the 30-day trial; how to select a non-default Xcode; working-directory key; Node 24 install method.
9. GetMac: whether the GitLab executor can select the Xcode-27 RC images; Buildkite-runner page not read; default Xcode on the macOS 27 RC image (27.3 vs 27.2, pages disagree).
10. Expo EAS: whether a Capacitor project can be built with a custom build config; card requirement; the CLI-upload sentence.
11. Namespace: sign-in methods; whether the trial covers macOS `nsc` instances; Xcode versions.
12. Depot, Blacksmith: Xcode version lists; Depot CI without the GitHub App.
13. AWS EC2 Mac hourly price; AWS and Scaleway card requirements; Scaleway prices and macOS/Xcode versions (website HTTP 403); MacStadium prices (behind portal); MacinCloud plan detail (JS checkout).
14. Tuist, Ubicloud, BuildJet, fastlane: not examined.
15. All quotes were taken from tag-stripped text of the fetched bytes (or from .md/llms.txt sources); spacing around inline markup may differ from the rendered page by a space.
