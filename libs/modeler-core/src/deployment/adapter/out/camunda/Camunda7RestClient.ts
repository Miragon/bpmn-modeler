import { DeploymentConfig, DeploymentResult } from "../../../domain/deployment";
import {
    DeploymentFailedError,
    EngineInspectionFailedError,
    NothingDeployedError,
    StartInstanceFailedError,
} from "../../../domain/errors";
import { CamundaEnginePort, EngineInspectionPort } from "../../../port/deploymentPorts";
import { HttpClient } from "../../../../kernel/port/HttpClient";
import { EngineDeploymentSnapshot } from "../../../domain/deploymentVerification";
import { InspectionRequest } from "../../../domain/inspectionRequest";
import { SecretRedactor } from "../../../domain/secretRedactor";
import { EngineRoutes, expandRoute } from "../../../domain/engineRoutes";
import { StartInstanceConfig, StartInstanceResult } from "../../../domain/startInstance";
import { expandUrlTemplate, stripTrailingSlash } from "../../../domain/urlTemplate";
import { AuthHeaderResolver } from "./AuthHeaderResolver";
import { engineErrorDetail, requestRedactor } from "./engineError";
import { MultipartBuilder } from "./MultipartBuilder";

/**
 * Camunda 7 REST API client.
 *
 * Implements {@link CamundaEnginePort} with Camunda Platform 7–specific URL
 * paths, multipart field names, and response shapes, plus the C7-only
 * {@link EngineInspectionPort} deployment lookup.
 */
export class Camunda7RestClient implements CamundaEnginePort, EngineInspectionPort {
    private static readonly DEPLOYED_DEFINITION_FIELDS = [
        "deployedProcessDefinitions",
        "deployedDecisionDefinitions",
        "deployedDecisionRequirementsDefinitions",
        "deployedCaseDefinitions",
    ];

    /**
     * @param httpClient Transport abstraction for HTTP POST requests.
     * @param authResolver Resolves auth configs into concrete HTTP headers.
     * @param currentRoutes Reads Camunda 7's routes at each request, used where the
     *   target has no override.
     */
    constructor(
        private readonly httpClient: HttpClient,
        private readonly authResolver: AuthHeaderResolver,
        private readonly currentRoutes: () => EngineRoutes,
    ) {}

    /**
     * Deploys resources to Camunda 7 via `POST` to the deploy route.
     *
     * The multipart body includes `deployment-name`, optional `tenant-id`,
     * `deployment-source`, and one file part per resource (part name = filename).
     *
     * @param config Validated deployment configuration.
     * @param fileContents Map of filename (basename) → UTF-8 file content.
     * @returns A {@link DeploymentResult} with the server-assigned deployment ID.
     * @throws {DeploymentFailedError} If the server returns a non-2xx status.
     * @throws {NothingDeployedError} If the engine accepted it but created no definition.
     */
    async deploy(
        config: DeploymentConfig,
        fileContents: Map<string, string>,
    ): Promise<DeploymentResult> {
        const builder = new MultipartBuilder();

        builder.addField("deployment-name", config.deploymentName);
        if (config.tenantId.trim()) {
            builder.addField("tenant-id", config.tenantId);
        }
        builder.addField("deployment-source", "BPMN Modeler");

        for (const [filename, content] of fileContents) {
            builder.addFile(filename, filename, content);
        }

        const { body, boundary } = builder.build();

        const fullUrl =
            config.deployUrl ??
            expandRoute(this.currentRoutes().deployUrl, { endpoint: config.endpoint });
        const extraHeaders = await this.authResolver.resolve(config.auth, config.redactor());

        const { status, body: responseBody } = await this.httpClient.postMultipart(
            fullUrl,
            body,
            boundary,
            extraHeaders,
        );

        if (status < 200 || status >= 300) {
            throw new DeploymentFailedError(
                status,
                engineErrorDetail(
                    responseBody,
                    requestRedactor(config.redactor(), extraHeaders, fullUrl, config.endpoint),
                ),
            );
        }

        let deploymentId: string | undefined;
        let definitionCount: number | undefined;
        try {
            const json = JSON.parse(responseBody);
            deploymentId = json.id !== undefined ? String(json.id) : undefined;
            definitionCount = this.countDeployedDefinitions(json);
        } catch {
            // Response was not valid JSON — deploymentId remains undefined.
        }
        if (definitionCount === 0) {
            throw new NothingDeployedError(config.deploymentName, deploymentId);
        }

        return new DeploymentResult(
            true,
            `Deployment '${config.deploymentName}' succeeded.`,
            deploymentId,
        );
    }

    /** `undefined` when the answer has none of the fields, as from a gateway in front of the engine. */
    private countDeployedDefinitions(json: Record<string, unknown>): number | undefined {
        const fields = Camunda7RestClient.DEPLOYED_DEFINITION_FIELDS.filter(
            (field) => field in json,
        );
        if (fields.length === 0) return undefined;
        return fields.reduce((count, field) => count + Object.keys(json[field] ?? {}).length, 0);
    }

    /**
     * Starts a process instance on Camunda 7 via `POST` to the start route.
     *
     * @param config Validated start-instance configuration.
     * @returns A {@link StartInstanceResult} with the server-assigned instance ID.
     * @throws {StartInstanceFailedError} If the server returns a non-2xx status.
     */
    async startInstance(config: StartInstanceConfig): Promise<StartInstanceResult> {
        const extraHeaders = await this.authResolver.resolve(config.auth, config.redactor());

        const fullUrl = config.startInstanceUrl
            ? expandUrlTemplate(config.startInstanceUrl, {
                  processDefinitionKey: config.processDefinitionKey,
              })
            : expandRoute(this.currentRoutes().startInstanceUrl, {
                  endpoint: config.endpoint,
                  processDefinitionKey: config.processDefinitionKey,
              });
        const requestBody = {
            variables: config.payload ?? {},
        };

        const { status, body: responseBody } = await this.httpClient.postJson(
            fullUrl,
            requestBody,
            extraHeaders,
        );

        if (status < 200 || status >= 300) {
            throw new StartInstanceFailedError(
                status,
                engineErrorDetail(
                    responseBody,
                    requestRedactor(config.redactor(), extraHeaders, fullUrl, config.endpoint),
                ),
            );
        }

        let processInstanceId: string | undefined;
        try {
            const json = JSON.parse(responseBody);
            processInstanceId = json.id !== undefined ? String(json.id) : undefined;
        } catch {
            // Response was not valid JSON — processInstanceId remains undefined.
        }

        return new StartInstanceResult(
            true,
            `Process instance started successfully.`,
            processInstanceId,
        );
    }

    /**
     * Looks up the engine's latest version of a process:
     * `GET /process-definition/key/{key}[/tenant-id/{tenantId}]`, then the
     * deployed XML via `GET /process-definition/{id}/xml`, then (best-effort)
     * the deployment time via `GET /deployment/{deploymentId}`.
     *
     * The `endpoints.deploy` override is deliberately not applied — lookups
     * need the plain REST base URL.
     *
     * @returns the snapshot, or `undefined` when the key is not deployed (404).
     * @throws {EngineInspectionFailedError} on any other non-2xx response.
     */
    async fetchLatestDefinition(
        request: InspectionRequest,
    ): Promise<EngineDeploymentSnapshot | undefined> {
        const base = stripTrailingSlash(request.endpoint);
        const requestSecrets = request.redactor();
        const headers = await this.authResolver.resolve(request.auth, requestSecrets);

        const keyPath = request.tenantId.trim()
            ? `key/${encodeURIComponent(request.processKey)}/tenant-id/${encodeURIComponent(request.tenantId.trim())}`
            : `key/${encodeURIComponent(request.processKey)}`;
        const redactor = requestRedactor(requestSecrets, headers, request.endpoint);
        const definition = await this.getJsonOrThrow(
            `${base}/process-definition/${keyPath}`,
            headers,
            redactor,
            { undefinedOn404: true },
        );
        if (definition === undefined) {
            return undefined;
        }

        const xmlResponse = await this.getJsonOrThrow(
            `${base}/process-definition/${encodeURIComponent(String(definition.id))}/xml`,
            headers,
            redactor,
        );

        return {
            processDefinitionId: String(definition.id),
            deploymentId: String(definition.deploymentId),
            resourceName: textOrEmpty(definition.resource),
            xml: textOrEmpty(xmlResponse?.bpmn20Xml),
            deploymentTime: await this.fetchDeploymentTime(
                base,
                String(definition.deploymentId),
                headers,
                redactor,
            ),
        };
    }

    /** Best-effort: a missing deployment time degrades the tooltip, never the verification. */
    private async fetchDeploymentTime(
        base: string,
        deploymentId: string,
        headers: Record<string, string>,
        redactor: SecretRedactor,
    ): Promise<string | undefined> {
        try {
            const deployment = await this.getJsonOrThrow(
                `${base}/deployment/${encodeURIComponent(deploymentId)}`,
                headers,
                redactor,
            );
            const time = deployment?.deploymentTime;
            return typeof time === "string" ? time : undefined;
        } catch {
            return undefined;
        }
    }

    private async getJsonOrThrow(
        url: string,
        headers: Record<string, string>,
        redactor: SecretRedactor,
        opts?: { undefinedOn404: boolean },
    ): Promise<Record<string, unknown> | undefined> {
        const { status, body } = await this.httpClient.getJson(url, headers);
        if (status === 404 && opts?.undefinedOn404) {
            return undefined;
        }
        if (status < 200 || status >= 300) {
            throw new EngineInspectionFailedError(status, engineErrorDetail(body, redactor));
        }
        try {
            return JSON.parse(body) as Record<string, unknown>;
        } catch {
            throw new EngineInspectionFailedError(status, "Response was not valid JSON");
        }
    }
}

function textOrEmpty(value: unknown): string {
    return typeof value === "string" ? value : "";
}
