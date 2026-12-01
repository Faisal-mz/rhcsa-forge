import { createContext, useContext } from 'react';
import { defaultVmNodes, type ExecutionMode, type VmNodeConfig } from '../store';
import type { VmNodeRuntime } from '../engine/vmAdapter';

export interface VmContextValue {
  executionMode: ExecutionMode;
  vmBridgeUrl: string;
  vmBridgeToken: string;
  vmNodes: VmNodeConfig[];
  activeNodeId: string;
  realRebootOnGrade: boolean;
  nodePasswords: Record<string, string>;
  nodeJumpPasswords: Record<string, string>;
  setNodePassword: (nodeId: string, password: string) => void;
  setNodeJumpPassword: (nodeId: string, password: string) => void;
  withNodePassword: (node: VmNodeConfig) => VmNodeRuntime;
  setExecutionMode: (mode: ExecutionMode) => void;
  setActiveNodeId: (nodeId: string) => void;
  openVmSettings: () => void;
}

const DEFAULT_VALUE: VmContextValue = {
  executionMode: 'sim',
  vmBridgeUrl: 'http://127.0.0.1:8787',
  vmBridgeToken: '',
  vmNodes: defaultVmNodes(),
  activeNodeId: 'node1',
  realRebootOnGrade: false,
  nodePasswords: {},
  nodeJumpPasswords: {},
  setNodePassword: () => {},
  setNodeJumpPassword: () => {},
  withNodePassword: node => node,
  setExecutionMode: () => {},
  setActiveNodeId: () => {},
  openVmSettings: () => {},
};

export const VmContext = createContext<VmContextValue>(DEFAULT_VALUE);

export function useVmSettings(): VmContextValue {
  return useContext(VmContext);
}
