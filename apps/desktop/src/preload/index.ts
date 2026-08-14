import {
  PI_DESKTOP_CHANNELS,
  type PiDesktopBridge,
  type PiDesktopClientEvent,
  type PiDesktopEvent,
  type PiProviderAuthEvent,
  type PiSessionReplacement,
} from "@pi-desktop/contracts";
import { contextBridge, ipcRenderer } from "electron";

const listeners = new Map<string, (event: PiDesktopClientEvent) => void>();
const providerAuthListeners = new Set<(event: PiProviderAuthEvent) => void>();
const sessionReplacementListeners = new Set<
  (event: PiSessionReplacement) => void
>();

ipcRenderer.on(PI_DESKTOP_CHANNELS.event, (_event, payload: PiDesktopEvent) => {
  listeners.get(payload.subscriptionId)?.(payload.event);
});
ipcRenderer.on(
  PI_DESKTOP_CHANNELS.providerAuthEvent,
  (_event, payload: PiProviderAuthEvent) => {
    for (const listener of providerAuthListeners) listener(payload);
  },
);
ipcRenderer.on(
  PI_DESKTOP_CHANNELS.sessionReplaced,
  (_event, replacement: PiSessionReplacement) => {
    for (const listener of sessionReplacementListeners) listener(replacement);
  },
);

const bridge: PiDesktopBridge = {
  activateWorkspace: (workspacePath) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.activateWorkspace, workspacePath),
  abortBash: (target) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.abortBash, target),
  bootstrap: () => ipcRenderer.invoke(PI_DESKTOP_CHANNELS.bootstrap),
  chooseWorkspace: () =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.chooseWorkspace),
  cloneSession: (target) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.cloneSession, target),
  compactSession: (target, customInstructions) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.compactSession,
      target,
      customInstructions,
    ),
  exportSession: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.exportSession, request),
  executeBash: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.executeBash, request),
  forkSession: (target, entryId) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.forkSession, target, entryId),
  getSessionTree: (target) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.getSessionTree, target),
  importSession: (target) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.importSession, target),
  invoke: (method, args) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.invoke, { args, method }),
  getPackageDetail: (source) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.getPackageDetail, source),
  listAgentSettings: (workspacePath) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.listAgentSettings, workspacePath),
  listCommands: (workspacePath, threadId) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.listCommands,
      workspacePath,
      threadId,
    ),
  listFileReferences: (workspacePath, query) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.listFileReferences,
      workspacePath,
      query,
    ),
  listPackages: (workspacePath) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.listPackages, workspacePath),
  listResources: (workspacePath) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.listResources, workspacePath),
  reloadResources: () =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.reloadResources),
  searchPackages: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.searchPackages, request),
  installPackage: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.installPackage, request),
  updatePackage: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.updatePackage, request),
  removePackage: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.removePackage, request),
  updateResource: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.updateResource, request),
  listProviders: (workspacePath) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.listProviders, workspacePath),
  listRunTimings: (workspacePath, threadId) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.listRunTimings,
      workspacePath,
      threadId,
    ),
  loginProvider: (input) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.loginProvider, input),
  logoutProvider: (workspacePath, providerId) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.logoutProvider,
      workspacePath,
      providerId,
    ),
  navigateSessionTree: (request) =>
    ipcRenderer.invoke(PI_DESKTOP_CHANNELS.navigateSessionTree, request),
  onProviderAuthEvent: (listener) => {
    providerAuthListeners.add(listener);
    return () => providerAuthListeners.delete(listener);
  },
  onSessionReplaced: (listener) => {
    sessionReplacementListeners.add(listener);
    return () => sessionReplacementListeners.delete(listener);
  },
  resolveProjectTrust: (workspacePath, choice) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.resolveProjectTrust,
      workspacePath,
      choice,
    ),
  respondProviderAuth: (flowId, promptId, value) =>
    ipcRenderer.send(
      PI_DESKTOP_CHANNELS.respondProviderAuth,
      flowId,
      promptId,
      value,
    ),
  cancelProviderAuth: (flowId) =>
    ipcRenderer.send(PI_DESKTOP_CHANNELS.cancelProviderAuth, flowId),
  setThreadPinned: (threadId, pinned) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.setThreadPinned,
      threadId,
      pinned,
    ),
  setWindowTitle: (title) =>
    ipcRenderer.send(PI_DESKTOP_CHANNELS.setWindowTitle, title),
  subscribe: (subscription, listener) => {
    listeners.set(subscription.subscriptionId, listener);
    ipcRenderer.send(PI_DESKTOP_CHANNELS.subscribe, subscription);
  },
  unsubscribe: (subscriptionId) => {
    listeners.delete(subscriptionId);
    ipcRenderer.send(PI_DESKTOP_CHANNELS.unsubscribe, subscriptionId);
  },
  updateAgentSettings: (workspacePath, settings) =>
    ipcRenderer.invoke(
      PI_DESKTOP_CHANNELS.updateAgentSettings,
      workspacePath,
      settings,
    ),
};

contextBridge.exposeInMainWorld("piDesktop", bridge);
