import type { AdbClient } from './adb';
import { readForegroundApp, readScreenSize } from './device-context';
import type { ScreenSize } from '../memory/memory-model';
import { extractUiXml, parseUiDump, type UiNode } from './ui-tree';

export interface DeviceUiState {
  nodes: UiNode[];
  packageName?: string;
  screen?: ScreenSize;
}

export const UI_DUMP_COMMAND =
  'uiautomator dump /data/local/tmp/window_dump.xml >/dev/null 2>&1; cat /data/local/tmp/window_dump.xml';

/**
 * Reads the current screen's control tree together with the foreground package and screen size.
 * Shared by manual recording (anchors) and the replay engine (verifying / locating steps).
 */
export async function readUiState(adb: AdbClient, serial: string): Promise<DeviceUiState> {
  const [dump, foreground, screen] = await Promise.all([
    adb.shell(serial, UI_DUMP_COMMAND),
    readForegroundApp(adb, serial).catch(() => undefined),
    readScreenSize(adb, serial).catch(() => undefined),
  ]);
  const xml = extractUiXml(dump.stdout);
  if (!xml) {
    const output = `${dump.stdout}\n${dump.stderr}`.trim();
    throw new Error(
      `读取控件树失败${output ? `：${output.slice(0, 200)}` : ''}。当前界面可能正在加载或没有可读控件。`,
    );
  }
  const state: DeviceUiState = { nodes: parseUiDump(xml) };
  const packageName = foreground?.split('/')[0]?.trim();
  if (packageName) state.packageName = packageName;
  if (screen) state.screen = screen;
  return state;
}
