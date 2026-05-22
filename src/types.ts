export type HarnessName = string;

export type ExportLayout = 'preserve-relative-paths' | 'flatten';
export type LogVerbosity = 'minimal' | 'detailed';
export type FileStatus = 'approved' | 'skipped' | 'pruned';
export type ScanStatus = 'clean' | 'credential_detected' | 'scanner_error';

export interface HarnessConfig {
  allowedList: string[];
  patterns?: string[];
  additionalPatterns?: string[];
}

export interface HtmlExportConfig {
  enabled: boolean;
  showRawEvents: boolean;
  subagentDirectoryNames: Record<HarnessName, string[]>;
}

export interface PplishConfig {
  exportDir: string;
  scanner: {
    type: 'trufflehog';
    failOpen: boolean;
    timeoutMs: number;
  };
  export: {
    layout: ExportLayout;
    pruneStale: boolean;
    keepPreviousOnScanFailure: boolean;
    logVerbosity: LogVerbosity;
    html: HtmlExportConfig;
  };
  harnesses: Record<HarnessName, HarnessConfig>;
}

export interface StateFileEntry {
  harness: string;
  allowedRoot: string;
  sourceHash: string;
  exportedPath: string;
  status: FileStatus;
  lastScannedAt: string;
  scanner: string;
}

export interface StateFile {
  version: 1;
  files: Record<string, StateFileEntry>;
}

export interface DiscoveredFile {
  harness: string;
  sourcePath: string;
  allowedRoot: string;
  relativePath: string;
}

export interface ScanResult {
  status: ScanStatus;
  scanner: string;
  exitCode?: number;
  message?: string;
}

export interface Scanner {
  scanFile(path: string): Promise<ScanResult>;
}

export type SkipReason =
  | 'credential_detected'
  | 'scanner_error'
  | 'export_path_collision'
  | 'unreadable_source'
  | 'invalid_discovered_file_state';

export interface SkipLogEntry {
  timestamp: string;
  harness: string;
  sourcePath: string;
  reason: SkipReason;
  scanner?: string;
  exitCode?: number;
  message?: string;
}
