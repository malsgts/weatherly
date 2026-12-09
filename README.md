# Weatherly

A calm, responsive local-weather app, with a complete development deployment path using GitHub, Terraform, Amazon EKS, ECR, and Argo CD.

**Deployment status:** The AWS development infrastructure was destroyed after verification on October 21, 2026. The hosted app and Argo CD endpoint are offline. Application source and deployment configuration are preserved.

**Repository:** [malsgts/weatherly](https://github.com/malsgts/weatherly) (public). Workflow logs are public too, so the administrator IP, admin ARN and origin secret are GitHub secrets, which Actions masks in logs.

## App

- Current temperature, feels-like temperature, humidity, wind, rain probability, and UV index.
- City search, quick locations, and opt-in browser geolocation.
- A 24-hour outlook, seven-day forecast, sunrise, sunset, and daylight duration.
- Celsius/Fahrenheit and km/h/mph switching; remembered city and units.
- Location-aware time zones, daylight-saving-safe calendar labels, loading/error states, and retries.
- Live data from [Open-Meteo](https://open-meteo.com/) and city data from [GeoNames](https://www.geonames.org/).

The app uses Open-Meteo's free, noncommercial API for this development project. A commercial release needs an appropriate API agreement. Coordinates are sent to Open-Meteo only to request weather; browser geolocation is requested only when the visitor clicks **Use my location**. No database or user accounts are needed. Preferences stay in the visitor's browser. Fonts are self-hosted (SIL Open Font License, see `public/fonts/`), so visitors' browsers contact only this site and Open-Meteo.

## Local development

Use the Node.js version in `.nvmrc`. Run `npm ci --ignore-scripts` to install the development linter. The application has no runtime npm dependencies.

```sh
npm start
# http://localhost:4173
npm run check
npm test
```

For automatic server restarts, use `npm run dev`. Health check: `GET /healthz`.

```sh
docker build -t weatherly:local .
docker run --rm --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  -p 8080:8080 weatherly:local
```

## AWS architecture

```mermaid
flowchart LR
  GitHub[GitHub main] --> CI[GitHub Actions: test and build]
  CI --> ECR[Amazon ECR: immutable image]
  CI --> GitOps[Git branch: codex/deploy-dev]
  GitOps --> Argo[Argo CD]
  Argo --> EKS[EKS app Deployment]
  ECR --> EKS
  Browser --> CF[CloudFront HTTPS]
  CF --> ALB[Application Load Balancer]
  ALB --> EKS
```

Terraform owns the VPC, public subnets, EKS cluster/node group/add-ons, encrypted node disks, ECR, ALB, CloudFront, cluster control-plane logging, and VPC flow logs for rejected traffic. Argo CD owns only the app Deployment and Service. A stable NodePort connects the Terraform-managed ALB target group to the managed node group's Auto Scaling group, so this small development setup does not require another load balancer controller.

The single `t3.medium` node is intentionally **not highly available**. Its public subnet avoids a NAT gateway charge. No SSH access is configured; application NodePort traffic is allowed only from the ALB. The Kubernetes API accepts public traffic only from the configured administrator `/32` and also has a private endpoint. CloudFront provides HTTPS without requiring a custom domain. Traffic from CloudFront to the ALB uses HTTP and is restricted to CloudFront's origin-facing prefix list. Because that list covers every CloudFront distribution, CloudFront also sends a secret `X-Origin-Verify` header, and the ALB returns 403 to requests without it. CloudFront adds HSTS. Use TLS to the origin with a custom domain/certificate for a production deployment; the default CloudFront certificate also cannot enforce a TLS 1.2 minimum for viewers.

Two app replicas share the development node. The app runs without root, Linux capabilities, a writable root filesystem, or a mounted Kubernetes service account token. NetworkPolicies, enforced by the VPC CNI add-on, deny all pod traffic except HTTP from inside the VPC. Startup, readiness, and liveness probes and a short preStop pause support rolling updates without dropped requests. Browser geolocation works over the CloudFront HTTPS address or localhost.

### Cost and lifecycle

Plan for approximately **US$130–160/month at low traffic**, before taxes/credits, with the development cluster running continuously. This is an estimate, not a quote: EKS standard-support control plane alone is $0.10/hour (about $73 for 730 hours); EC2, ALB, public IPv4, disk, logging, registry storage, and traffic are additional. Check [EKS pricing](https://aws.amazon.com/eks/pricing/), [EC2 pricing](https://aws.amazon.com/ec2/pricing/on-demand/), [ELB pricing](https://aws.amazon.com/elasticloadbalancing/pricing/), and [VPC pricing](https://aws.amazon.com/vpc/pricing/). The configuration opts into standard Kubernetes support, avoiding automatic enrollment in paid extended support.

Destroy the cluster stack when finished to stop its recurring charges. Scaling nodes to zero does not stop EKS control-plane or ALB charges. Bootstrap state storage and identities are managed separately and the state bucket has deletion protection.

## Deployment

Prerequisites: AWS CLI with an authorized bootstrap identity, GitHub CLI signed in as a repository administrator, kubectl, Docker, gpg, and Terraform >=1.10. The checked-in installer downloads Terraform 1.17.0 from HashiCorp, verifies HashiCorp's signature on the checksum file against the pinned key fingerprint, then verifies the archive checksum. The kubectl installer also checks the Kubernetes release signature when `cosign` is installed. No long-lived AWS credentials are stored in GitHub.

1. Create a private GitHub repository and initialize this directory as its own Git repository on `main`. Keep `.tools/`, `artifacts/`, local variables, state, and plan files out of Git.
2. Install Terraform and initialize the bootstrap stack:

```sh
bash scripts/install-terraform.sh
bash scripts/install-kubectl.sh
.tools/terraform -chdir=infra/bootstrap init
# Read the exact immutable OIDC subject prefix for this newly created repository:
gh api repos/OWNER/REPO/actions/oidc/customization/sub --jq .sub_claim_prefix
.tools/terraform -chdir=infra/bootstrap plan \
  -var='github_repository=OWNER/REPO' \
  -var='github_oidc_subject_prefix=repo:OWNER@OWNER_ID/REPO@REPO_ID' \
  -out=bootstrap.tfplan
.tools/terraform -chdir=infra/bootstrap apply bootstrap.tfplan
```

Use the exact subject prefix returned by the API. New repositories use immutable owner/repository IDs; older repositories can use `repo:OWNER/REPO`. See [GitHub's immutable OIDC subject documentation](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims). Save these inputs in ignored `infra/bootstrap/terraform.tfvars.json` for later plans. If the account already has GitHub's OIDC provider, supply `existing_github_oidc_provider_arn` in the bootstrap plan to reuse it. Do not create a duplicate provider. Bootstrap creates encrypted/versioned private state storage (old versions expire after 90 days, keeping at least 20), the cluster/node/flow-log roles, an ECR-only build role, and a separate elevated infrastructure role. Each GitHub role trusts only jobs running in its own GitHub environment: `dev-build` for the build role, and `dev-infra-plan` or `dev-infra` for the infrastructure role. Those environments accept only `main`. Both infrastructure environments require owner approval while they share a write-capable role. The infrastructure role has broad EC2/ELB/CloudFront management permissions and should be used in a **dedicated development AWS account**. It cannot edit the bootstrap roles, may pass only the fixed cluster/node/flow-log roles, and can delete EC2 and load balancer resources only when they carry this project's `Project` tag.

3. Configure the project and migrate the bootstrap state after the bucket exists:

```sh
node scripts/configure.mjs OWNER/REPO
# This discovers your public IPv4 address. Pass an explicit IP/32 as a second argument if needed.
.tools/terraform -chdir=infra/bootstrap init -migrate-state -force-copy \
  -backend-config='bucket=STATE_BUCKET_FROM_BOOTSTRAP' \
  -backend-config='key=bootstrap/dev.tfstate' \
  -backend-config='region=us-east-1' \
  -backend-config='encrypt=true' \
  -backend-config='use_lockfile=true'
.tools/terraform -chdir=infra/cluster init -backend-config=backend.hcl
.tools/terraform -chdir=infra/cluster plan -out=deployment.tfplan
.tools/terraform -chdir=infra/cluster apply deployment.tfplan
```

The bootstrap backend declaration is generated locally and ignored by Git to permit the first initialization before the bucket exists. When restoring on another machine, recreate it and initialize against the same bucket/key. Treat state as sensitive and preserve S3 version history. Subsequent infrastructure plans use native S3 locking.

4. Apply the repository settings, set GitHub variables and secrets, commit the source/configuration, and push `main`:

```sh
node scripts/harden-github.mjs OWNER/REPO   # environments, rulesets, secret scanning, Dependabot alerts
node scripts/configure-github.mjs
git add .
git commit -m 'Build Weatherly with AWS Kubernetes GitOps deployment'
git push -u origin main
```

The App workflow tests the code, validates the Kubernetes manifests (kubeconform) and configuration (Checkov), then builds a Linux/amd64 image, smoke-tests it, scans it for high and critical vulnerabilities, pushes that same image, records a signed build-provenance attestation, and commits its immutable digest to `codex/deploy-dev`. The build role has no Kubernetes deployment permissions. Actions are pinned to commit SHAs. Dependabot proposes grouped dependency updates after a short cooldown.

5. After the initial App workflow succeeds, bootstrap Argo CD and its read-only deploy key:

```sh
node scripts/bootstrap-argocd.mjs
.tools/terraform -chdir=infra/cluster output -raw app_url
```

This installs Argo CD v3.5.10 (pinned to the release commit and checked against a SHA-256 checksum), creates the app namespace with restricted Pod Security, registers a read-only GitHub deploy key, pipes the key into a Kubernetes Secret without logging it, and applies a scoped Argo CD project/application. It uses the checksum-verified `.tools/kubectl` matching Kubernetes 1.37 when installed. Local kubeconfig and the key stay under ignored `artifacts/`. Argo CD's interface stays private inside the cluster.

## Ongoing changes

- **App release:** merge tested source changes into `main`. Actions builds the image and updates `codex/deploy-dev`; Argo CD automatically synchronizes it and corrects drift.
- **App rollback:** revert the corresponding deployment commit on `codex/deploy-dev` to restore its earlier image digest. ECR images do not expire automatically, so previous releases remain pullable.
- **Infrastructure:** pull requests validate Terraform without AWS credentials. Dispatch the Infrastructure workflow on `main` with `plan` to review changes. With `apply`, the `plan` job runs first; read its output, then approve the `dev-infra` deployment. The `apply` job re-plans and stops if the changes differ from the reviewed plan. Infrastructure has no continuous reconciliation controller; run plans to detect cloud drift.
- **Admin IP change:** update `admin_cidr` in ignored `infra/cluster/terraform.tfvars.json` and the `EKS_ADMIN_CIDR` secret in GitHub, then apply the cluster stack.
- **Argo CD UI:** `KUBECONFIG=artifacts/kubeconfig kubectl -n argocd port-forward svc/argocd-server 8443:443`. Retrieve its initial admin password privately from the cluster; do not post it in logs.
- **Teardown:** inspect a destroy plan, then run `.tools/terraform -chdir=infra/cluster destroy`. This intentionally removes the app infrastructure and ECR images. Keep bootstrap identities and state storage until their retention is no longer needed.

Production work would add private worker subnets, multiple nodes/AZs, restricted workload identities, origin TLS, budget alerts, and a reviewed production promotion process.

## Re-create the development environment after teardown

The App and Infrastructure workflows run PR checks. AWS deployment jobs require the repository variable `AWS_DEPLOYMENT_ENABLED` to be `true`. The old Argo CD deploy key was revoked. Re-apply the bootstrap stack first: GitHub roles now trust environments instead of the `main` branch directly. After recreating the bootstrap resources and cluster, re-run `scripts/harden-github.mjs` and `scripts/configure-github.mjs`, and set `AWS_DEPLOYMENT_ENABLED=true`. The archived deployment branch is locked. Before publishing, configure a dedicated release identity in the branch ruleset and give the release workflow its credentials. Then dispatch the App workflow and rerun the Argo CD bootstrap helper. New CloudFront distributions receive a new application URL.

Private Terraform state backups and the teardown verification report are retained locally under ignored `artifacts/teardown/`. The bootstrap state backend was migrated locally before its S3 bucket was deleted.

## Security checks

PRs run ESLint, Dependency Review (high and critical advisory threshold), and zizmor (high severity and high confidence). GitHub CodeQL default setup analyzes JavaScript and Actions on pull requests, default-branch updates, and weekly using the extended query suite. The main branch requires both language analysis jobs. If GitHub omits the scans on a Dependabot-authored update, a maintainer can push a reviewed commit to the PR branch to trigger them. Verify that both analyses completed on the current commit before merging.

The App workflow inventories each tested image with Syft and stores its SPDX SBOM and complete Grype JSON report in Actions artifacts for 30 days. High and critical findings fail the job after the report is uploaded, including findings without a published fix. The runtime image contains Node, its Alpine libraries, CA roots, and the app. The APK database is retained for vulnerability matching. Release reports reference the run and commit; the release job signs an SBOM attestation against the published registry digest. The ZAP baseline spiders the local test container on an isolated network and retains passive findings for 14 days. Warnings are for triage; scanner errors fail CI. Edge headers such as HSTS are applied by CloudFront and can only be verified after deployment.

### Registry scanning on redeployment

The separate Terraform root `infra/registry-security` enables Inspector-backed continuous ECR scanning for repositories matching the Weatherly filter. ECR owns one scanning policy per account and region, and Inspector usage can incur charges. In a shared registry, incorporate the rule into its existing owner's configuration to preserve other repositories' coverage.

In the dedicated dev account, after recreating the backend bucket and before publishing the first image, inspect the regional policy with `aws ecr get-registry-scanning-configuration --region us-east-1`. Initialize the registry-security root with the same bucket and region as the cluster backend, review its Terraform plan, then apply it with a registry administrator. Its state is separate from the app cluster and its lifecycle is managed independently. Confirm continuous coverage in ECR/Inspector after publishing.
