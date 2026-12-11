import {
  suggestMcpServerName,
  type AgentMcpServer,
  type EnvironmentId,
  type McpServerConfig,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { toastManager } from "../ui/toast";
import {
  configOf,
  draftOf,
  draftProblem,
  keepsSavedValue,
  newVariableDraft,
  type McpServerDraft,
  type McpServerDraftProblem,
  type McpVariableDraft,
} from "./mcpServerForm.logic";

export type GrafanaDeployment = "oss" | "cloud";

type Mode =
  | { readonly kind: "add"; readonly grafana?: GrafanaDeployment; readonly fromWelcome?: boolean }
  | { readonly kind: "edit"; readonly name: string; readonly config: McpServerConfig }
  | { readonly kind: "import"; readonly name: string; readonly server: AgentMcpServer };

type DialogMode = Mode | { readonly kind: "connect-grafana"; readonly fromWelcome?: boolean };

/** Adding, editing and importing an environment's MCP servers, which every agent there gets. */
export function useMcpServerDialog(options: {
  readonly environmentId: EnvironmentId;
  /** The environment's server names. */
  readonly names: ReadonlySet<string>;
  /** After a server is added, by hand or from an agent's config. */
  readonly onAdded?: (
    name: string,
    config: McpServerConfig,
    grafana: GrafanaDeployment | undefined,
  ) => void;
  /** Onboarding offers an environment-wide gateway opt-in when it is off. */
  readonly requireGatewayOptIn?: boolean;
}) {
  const [session, setSession] = useState<{
    readonly mode: DialogMode;
    readonly id: number;
  } | null>(null);
  // Never reset, so a save that finishes late can't match a dialog opened after it.
  const sessions = useRef(0);
  const optionId = useId();
  const fromWelcome =
    (session?.mode.kind === "add" || session?.mode.kind === "connect-grafana") &&
    session.mode.fromWelcome === true;
  const open = (mode: DialogMode) => setSession({ mode, id: ++sessions.current });
  const chooseGrafana = (grafana: GrafanaDeployment) => open({ kind: "add", grafana, fromWelcome });
  const dialog = (
    <Dialog
      open={session !== null}
      onOpenChange={(next) => {
        if (!next) setSession(null);
      }}
    >
      <DialogPopup className="max-w-xl">
        {session === null ? null : session.mode.kind === "connect-grafana" ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {session.mode.fromWelcome ? (
                  <T>Connect observability tools</T>
                ) : (
                  <T>Connect Grafana</T>
                )}
              </DialogTitle>
              {session.mode.fromWelcome ? null : (
                <DialogDescription>
                  <T>Choose where your Grafana instance runs.</T>
                </DialogDescription>
              )}
            </DialogHeader>
            <DialogPanel>
              <div className="grid gap-3">
                {session.mode.fromWelcome ? (
                  <h3 className="text-sm font-medium">
                    <T>Grafana</T>
                  </h3>
                ) : null}
                <div className="grid gap-1">
                  <Button
                    variant="outline"
                    aria-describedby={`${optionId}-oss`}
                    onClick={() => chooseGrafana("oss")}
                  >
                    <T>Self-hosted Grafana</T>
                  </Button>
                  <p id={`${optionId}-oss`} className="text-xs text-muted-foreground">
                    <T>Use a Grafana MCP server you run.</T>
                  </p>
                </div>
                <div className="grid gap-1">
                  <Button
                    variant="outline"
                    aria-describedby={`${optionId}-cloud`}
                    onClick={() => chooseGrafana("cloud")}
                  >
                    <T>Grafana Cloud</T>
                  </Button>
                  <p id={`${optionId}-cloud`} className="text-xs text-muted-foreground">
                    <T>Sign in with your Grafana Cloud account.</T>
                  </p>
                </div>
              </div>
            </DialogPanel>
          </>
        ) : (
          <McpServerForm
            key={session.id}
            mode={session.mode}
            environmentId={options.environmentId}
            names={options.names}
            requireGatewayOptIn={options.requireGatewayOptIn === true}
            onBack={
              session.mode.kind === "add" && session.mode.grafana !== undefined
                ? () => open({ kind: "connect-grafana", fromWelcome })
                : undefined
            }
            {...(options.onAdded === undefined ? {} : { onAdded: options.onAdded })}
            // A save that finishes after this dialog was replaced leaves the new one open.
            onClose={() => setSession((current) => (current?.id === session.id ? null : current))}
          />
        )}
      </DialogPopup>
    </Dialog>
  );
  return {
    add: () => open({ kind: "add" }),
    grafana: () => open({ kind: "connect-grafana" }),
    observability: () => open({ kind: "connect-grafana", fromWelcome: true }),
    edit: (name: string, config: McpServerConfig) => open({ kind: "edit", name, config }),
    importServer: (server: AgentMcpServer, name: string) => open({ kind: "import", name, server }),
    dialog,
  };
}

function initialDraft(mode: Mode, names: ReadonlySet<string>): McpServerDraft {
  switch (mode.kind) {
    case "add":
      return mode.grafana === undefined
        ? draftOf("")
        : draftOf(suggestMcpServerName(`grafana-${mode.grafana}`, names), {
            type: "http",
            url: mode.grafana === "cloud" ? "https://mcp.grafana.com/mcp" : "",
            headers: [],
          });
    case "edit":
      return draftOf(mode.name, mode.config.transport);
    case "import":
      return draftOf(mode.name, mode.server.transport);
  }
}

function McpServerForm({
  mode,
  environmentId,
  names,
  requireGatewayOptIn,
  onAdded,
  onBack,
  onClose,
}: {
  readonly mode: Mode;
  readonly environmentId: EnvironmentId;
  readonly names: ReadonlySet<string>;
  readonly requireGatewayOptIn: boolean;
  readonly onAdded?: (
    name: string,
    config: McpServerConfig,
    grafana: GrafanaDeployment | undefined,
  ) => void;
  readonly onBack: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const formId = useId();
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const signOut = useAtomCommand(serverEnvironment.mcpGatewaySignOut, { reportFailure: false });
  const [draft, setDraft] = useState(() => initialDraft(mode, names));
  const [attempted, setAttempted] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [gatewayOptIn, setGatewayOptIn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const taken = new Set([...names].filter((name) => mode.kind !== "edit" || name !== mode.name));
  // Another client or an agent can remove the server while this is open, and saving would add it
  // back. Once gone it stays gone, so a replacement with the same name is never overwritten.
  const [removed, setRemoved] = useState(false);
  if (!removed && mode.kind === "edit" && !names.has(mode.name)) setRemoved(true);
  const problem = attempted ? draftProblem(draft, taken) : undefined;
  const grafana = mode.kind === "add" ? mode.grafana : undefined;
  const askForGateway = grafana !== undefined && requireGatewayOptIn;
  const canSave = !saving && !removed && (!askForGateway || gatewayOptIn);

  const update = (patch: Partial<McpServerDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const updateVariable = (id: number, patch: Partial<McpVariableDraft>) =>
    update({
      variables: draft.variables.map((variable) =>
        variable.id === id ? { ...variable, ...patch } : variable,
      ),
    });

  const submit = async () => {
    if (!canSave) return;
    setAttempted(true);
    const invalid = draftProblem(draft, taken);
    if (invalid !== undefined) {
      if (grafana === "cloud" || (grafana === "oss" && invalid.field !== "url")) {
        setAdvancedOpen(true);
      }
      return;
    }
    const name = draft.name.trim();
    const config = configOf(draft, mode.kind === "edit" ? mode.config : undefined);
    setSaving(true);
    setFailure(null);
    // T3's sign-in belongs to the server's address: a new one would strand the old grant, out of
    // reach of Sign out and Remove, and moving back would revive it. So it goes first.
    const previous = mode.kind === "edit" ? mode.config.transport : undefined;
    const moved =
      previous?.type === "http" &&
      (config.transport.type !== "http" || config.transport.url !== previous.url);
    const signedOut = moved ? await signOut({ environmentId, input: { server: name } }) : undefined;
    const result =
      signedOut?._tag === "Failure"
        ? signedOut
        : await save({
            environmentId,
            input: {
              patch: {
                // Commit the opt-in with the server. Cancel and validation errors leave both alone.
                ...(askForGateway ? { mcpGatewayEnabled: true } : {}),
                mcpServers: { [name]: config },
              },
            },
          });
    setSaving(false);
    if (result._tag === "Failure") {
      setFailure(formatEnvironmentQueryError(result.cause, m));
      return;
    }
    onClose();
    if (mode.kind !== "edit") onAdded?.(name, config, grafana);
    toastManager.add({
      type: "success",
      title: mode.kind === "edit" ? gt`Saved ${{ server: name }}` : gt`Added ${{ server: name }}`,
    });
  };

  const http = draft.kind === "http";
  const nameField = (
    <Field label={<T>Name</T>} problem={problem?.field === "name" ? problem : undefined}>
      <Input
        value={draft.name}
        disabled={mode.kind === "edit"}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={problem?.field === "name"}
        onChange={(event) => update({ name: event.target.value })}
      />
    </Field>
  );
  const urlField = (
    <Field
      label={grafana === "oss" ? <T>MCP server URL</T> : <T>URL</T>}
      problem={problem?.field === "url" ? problem : undefined}
    >
      <Input
        value={draft.url}
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder={grafana === "oss" ? "https://mcp.example.com/mcp" : "https://"}
        aria-invalid={problem?.field === "url"}
        onChange={(event) => update({ url: event.target.value })}
      />
    </Field>
  );
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {grafana === "oss" ? (
            <T>Connect self-hosted Grafana</T>
          ) : grafana === "cloud" ? (
            <T>Connect Grafana Cloud</T>
          ) : mode.kind === "add" ? (
            gt`Add an MCP server`
          ) : mode.kind === "edit" ? (
            gt`Edit ${{ server: mode.name }}`
          ) : (
            gt`Add ${{ server: mode.name }} to T3 Code`
          )}
        </DialogTitle>
        <DialogDescription>
          {grafana === "oss" ? (
            <T>
              Use the endpoint of the MCP server you run for Grafana.{" "}
              <a
                href="https://grafana.com/docs/grafana/latest/ai-tools/mcp/set-up/"
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                Set up the Grafana MCP server
              </a>
            </T>
          ) : grafana === "cloud" ? (
            <T>Sign in in your browser to choose a Grafana Cloud stack.</T>
          ) : mode.kind === "import" ? (
            <T>Every agent gets it from T3 Code. The agent's own config stays as it is.</T>
          ) : (
            <T>Every agent in this environment gets it.</T>
          )}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form
          id={formId}
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {grafana === undefined ? nameField : null}
          {mode.kind === "add" && grafana === undefined ? (
            <ToggleGroup
              aria-label={gt`How T3 Code reaches it`}
              value={[draft.kind]}
              onValueChange={(values) => {
                const kind = values[0];
                if (kind === "stdio" || kind === "http") update({ kind });
              }}
            >
              <ToggleGroupItem value="stdio">
                <T>Command</T>
              </ToggleGroupItem>
              <ToggleGroupItem value="http">
                <T>URL</T>
              </ToggleGroupItem>
            </ToggleGroup>
          ) : null}
          {http ? (
            grafana === "cloud" ? null : (
              urlField
            )
          ) : (
            <>
              <Field
                label={<T>Command</T>}
                problem={problem?.field === "command" ? problem : undefined}
              >
                <Input
                  value={draft.command}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="npx"
                  aria-invalid={problem?.field === "command"}
                  onChange={(event) => update({ command: event.target.value })}
                />
              </Field>
              <Field label={<T>Arguments, one per line</T>}>
                <Textarea
                  value={draft.args}
                  rows={3}
                  spellCheck={false}
                  onChange={(event) => update({ args: event.target.value })}
                />
              </Field>
            </>
          )}
          {askForGateway ? (
            <div className="grid gap-1.5">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox
                  checked={gatewayOptIn}
                  onCheckedChange={setGatewayOptIn}
                  aria-describedby={`${formId}-gateway`}
                />
                <T>Enable MCP gateway for this environment</T>
              </label>
              <p id={`${formId}-gateway`} className="text-xs text-muted-foreground">
                <T>
                  When you add this server, T3 Code will route agents' HTTP MCP connections in this
                  environment through the gateway.
                </T>
              </p>
            </div>
          ) : null}
          <McpServerOptions
            collapsible={grafana !== undefined}
            open={advancedOpen}
            onOpenChange={setAdvancedOpen}
          >
            {grafana !== undefined ? nameField : null}
            {grafana === "cloud" ? urlField : null}
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label render={<span />}>
                  {http ? <T>Headers</T> : <T>Environment variables</T>}
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => update({ variables: [...draft.variables, newVariableDraft()] })}
                >
                  <PlusIcon aria-hidden />
                  {http ? <T>Add header</T> : <T>Add variable</T>}
                </Button>
              </div>
              {draft.variables.map((variable) => (
                <VariableRow
                  key={variable.id}
                  variable={variable}
                  http={http}
                  problem={
                    problem?.field === "variable" && problem.id === variable.id
                      ? problem
                      : undefined
                  }
                  onChange={(patch) => updateVariable(variable.id, patch)}
                  onRemove={() =>
                    update({ variables: draft.variables.filter(({ id }) => id !== variable.id) })
                  }
                />
              ))}
              <p className="text-xs text-muted-foreground">
                <T>
                  Write <code>{"${NAME}"}</code> to read a value from the environment's variables
                  instead of saving it here.
                </T>
              </p>
            </div>
            {http ? (
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label render={<span />}>
                    <T>Client registration</T>
                  </Label>
                  <ToggleGroup
                    aria-label={gt`Client registration`}
                    value={[draft.oauth.manual ? "manual" : "automatic"]}
                    onValueChange={(values) => {
                      const choice = values[0];
                      if (choice === "automatic" || choice === "manual") {
                        update({ oauth: { ...draft.oauth, manual: choice === "manual" } });
                      }
                    }}
                  >
                    <ToggleGroupItem value="automatic">
                      <T>Automatic</T>
                    </ToggleGroupItem>
                    <ToggleGroupItem value="manual">
                      <T>Manual</T>
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
                <p className="text-xs text-muted-foreground">
                  {draft.oauth.manual ? (
                    <T>
                      Use a client you registered with the server, for servers such as Google's that
                      don't let T3 Code register one.
                    </T>
                  ) : (
                    <T>
                      T3 Code registers a client itself when the server signs in with OAuth and
                      allows it.
                    </T>
                  )}
                </p>
                {draft.oauth.manual ? (
                  <>
                    <Field
                      label={<T>Client ID</T>}
                      problem={problem?.field === "clientId" ? problem : undefined}
                    >
                      <Input
                        value={draft.oauth.clientId}
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={problem?.field === "clientId"}
                        onChange={(event) =>
                          update({ oauth: { ...draft.oauth, clientId: event.target.value } })
                        }
                      />
                    </Field>
                    <Field label={<T>Client secret</T>}>
                      <Input
                        type="password"
                        value={draft.oauth.clientSecret}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={
                          draft.oauth.secretSaved
                            ? gt`Saved. Type to replace it.`
                            : gt`Only if the client has one`
                        }
                        onChange={(event) =>
                          update({ oauth: { ...draft.oauth, clientSecret: event.target.value } })
                        }
                      />
                    </Field>
                    <Field
                      label={<T>Issuer, if not the server's own</T>}
                      problem={problem?.field === "issuer" ? problem : undefined}
                    >
                      <Input
                        value={draft.oauth.issuer}
                        inputMode="url"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://"
                        aria-invalid={problem?.field === "issuer"}
                        onChange={(event) =>
                          update({ oauth: { ...draft.oauth, issuer: event.target.value } })
                        }
                      />
                    </Field>
                    <Field
                      label={<T>Token endpoint, if not on the issuer's address</T>}
                      problem={problem?.field === "tokenEndpoint" ? problem : undefined}
                    >
                      <Input
                        value={draft.oauth.tokenEndpoint}
                        inputMode="url"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://"
                        aria-invalid={problem?.field === "tokenEndpoint"}
                        onChange={(event) =>
                          update({ oauth: { ...draft.oauth, tokenEndpoint: event.target.value } })
                        }
                      />
                    </Field>
                  </>
                ) : null}
              </div>
            ) : null}
          </McpServerOptions>
          {mode.kind === "import" && mode.server.dropped.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {gt`T3 Code doesn't keep these settings: ${{ settings: mode.server.dropped.join(", ") }}.`}
            </p>
          ) : null}
          {removed ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              <T>This MCP server no longer exists.</T>
            </p>
          ) : null}
          {failure !== null ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {failure}
            </p>
          ) : null}
        </form>
      </DialogPanel>
      <DialogFooter variant="bare">
        {onBack === undefined ? null : (
          <Button variant="ghost" onClick={onBack} disabled={saving}>
            <T>Back</T>
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" form={formId} disabled={!canSave} aria-busy={saving}>
          {mode.kind === "edit" ? (
            <T>Save</T>
          ) : grafana === "cloud" ? (
            <T>Continue to sign-in</T>
          ) : grafana === "oss" ? (
            <T>Add Grafana</T>
          ) : (
            <T>Add server</T>
          )}
        </Button>
      </DialogFooter>
    </>
  );
}

function McpServerOptions({
  collapsible,
  open,
  onOpenChange,
  children,
}: {
  readonly collapsible: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: React.ReactNode;
}) {
  if (!collapsible) return children;
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger render={<Button type="button" variant="ghost-muted" size="sm" />}>
        <ChevronDownIcon aria-hidden className={open ? "rotate-180" : undefined} />
        <T>Advanced settings</T>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="grid gap-4 py-2">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function Field({
  label,
  problem,
  children,
}: {
  readonly label: React.ReactNode;
  readonly problem?: McpServerDraftProblem | undefined;
  readonly children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {problem === undefined ? null : <ProblemText problem={problem} />}
    </label>
  );
}

function ProblemText({ problem }: { readonly problem: McpServerDraftProblem }) {
  const message = (() => {
    switch (problem.field) {
      case "name":
        return problem.reason === "taken" ? (
          <T>T3 Code already has a server with this name.</T>
        ) : (
          <T>Use lowercase letters, digits, - and _, starting with a letter.</T>
        );
      case "command":
        return <T>Enter the command that starts the server.</T>;
      case "url":
        return problem.reason === "missing" ? (
          <T>Enter the server's URL.</T>
        ) : (
          <T>Enter an http:// or https:// URL.</T>
        );
      case "clientId":
        return <T>Enter the client ID you registered.</T>;
      case "issuer":
      case "tokenEndpoint":
        return <T>Enter an http:// or https:// URL.</T>;
      case "variable":
        return problem.reason === "name" ? (
          <T>Give it a name without spaces.</T>
        ) : problem.reason === "duplicate" ? (
          <T>This name is already used above.</T>
        ) : (
          <T>Enter a value, or remove it.</T>
        );
    }
  })();
  return (
    <span role="alert" className="text-xs text-destructive-foreground">
      {message}
    </span>
  );
}

function VariableRow({
  variable,
  http,
  problem,
  onChange,
  onRemove,
}: {
  readonly variable: McpVariableDraft;
  readonly http: boolean;
  readonly problem: McpServerDraftProblem | undefined;
  readonly onChange: (patch: Partial<McpVariableDraft>) => void;
  readonly onRemove: () => void;
}) {
  const gt = useGT();
  const saved = keepsSavedValue(variable);
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
        <Input
          size="sm"
          className="sm:w-44 sm:shrink-0"
          value={variable.name}
          autoComplete="off"
          spellCheck={false}
          // oxlint-disable-next-line t3code/no-untranslated-copy -- example names, which stay English
          placeholder={http ? "Authorization" : "API_KEY"}
          aria-label={http ? gt`Header name` : gt`Variable name`}
          aria-invalid={problem?.reason === "name" || problem?.reason === "duplicate"}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <Input
          size="sm"
          className="min-w-0 flex-1"
          type={variable.sensitive ? "password" : "text"}
          value={variable.value}
          autoComplete="off"
          spellCheck={false}
          placeholder={saved ? gt`Saved. Type to replace it.` : gt`Value`}
          aria-label={
            http
              ? gt`Value of header ${{ name: variable.name }}`
              : gt`Value of ${{ name: variable.name }}`
          }
          aria-invalid={problem?.reason === "value"}
          onChange={(event) => onChange({ value: event.target.value })}
        />
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <Checkbox
            checked={variable.sensitive}
            // A saved secret becomes plain text only once its value is typed again.
            disabled={saved}
            onCheckedChange={(checked) => onChange({ sensitive: checked })}
          />
          <T>Secret</T>
        </label>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost-destructive"
          aria-label={http ? gt`Remove header` : gt`Remove variable`}
          onClick={onRemove}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      {problem === undefined ? null : <ProblemText problem={problem} />}
    </div>
  );
}
