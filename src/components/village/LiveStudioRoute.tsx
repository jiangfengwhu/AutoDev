import { useCallback, useState } from 'react';
import {
  DEMO_PIPELINE_PHASES,
  type FactoryMode,
  type FactoryPipelineSnapshot,
  type FactoryStationId,
} from '../../lib/factoryPipelineState';
import type {
  AtmospherePresetId,
  CameraPresetId,
  VillageBuildingId,
} from '../../scene/villageConfig';
import { VillageViewport } from './VillageViewport';
import { VillageBottomDock } from './VillageBottomDock';

export interface LiveStudioRouteProps {
  snapshot: FactoryPipelineSnapshot;
  repoFullName: string;
  factoryMode: FactoryMode;
  runningTasksCount: number;
  demoPhaseIndex: number;
  demoPlaying: boolean;
  focusBuildingId: VillageBuildingId | null;
  focusBuildingNonce: number;
  paused: boolean;
  onSelectStation: (stationId: FactoryStationId) => void;
  onSelectBackgroundTasks: () => void;
  onSwitchMode: (mode: FactoryMode) => void;
  onCelebrationComplete: () => void;
  onDemoSelectPhase: (index: number) => void;
  onDemoTogglePlay: () => void;
  onDemoNextStep: () => void;
  onDemoReplay: () => void;
}

export default function LiveStudioRoute({
  snapshot,
  repoFullName,
  factoryMode,
  runningTasksCount,
  demoPhaseIndex,
  demoPlaying,
  focusBuildingId,
  focusBuildingNonce,
  paused,
  onSelectStation,
  onSelectBackgroundTasks,
  onSwitchMode,
  onCelebrationComplete,
  onDemoSelectPhase,
  onDemoTogglePlay,
  onDemoNextStep,
  onDemoReplay,
}: LiveStudioRouteProps) {
  const [atmospherePreset, setAtmospherePreset] = useState<AtmospherePresetId>('day');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId | null>('overview');
  const [cameraPresetNonce, setCameraPresetNonce] = useState(0);
  const [showBuildingLabels, setShowBuildingLabels] = useState(true);

  const handleSelectCameraPreset = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset);
    setCameraPresetNonce((n) => n + 1);
  }, []);

  const handleUserOrbitStart = useCallback(() => {
    setCameraPreset(null);
  }, []);

  const handleModeSwitch = useCallback(
    (nextMode: FactoryMode) => {
      onSwitchMode(nextMode);
      handleSelectCameraPreset('overview');
    },
    [handleSelectCameraPreset, onSwitchMode]
  );

  return (
    <div
      data-testid="live-studio-route"
      className="relative flex-1 min-w-0 min-h-0 w-full overflow-hidden bg-[#B6DCF6]"
    >
      <VillageViewport
        snapshot={snapshot}
        repoFullName={repoFullName}
        factoryMode={factoryMode}
        atmospherePreset={atmospherePreset}
        cameraPreset={cameraPreset}
        cameraPresetNonce={cameraPresetNonce}
        runningTasksCount={runningTasksCount}
        focusBuildingId={focusBuildingId}
        focusBuildingNonce={focusBuildingNonce}
        showBuildingLabels={showBuildingLabels}
        paused={paused}
        onSelectStation={onSelectStation}
        onSelectBackgroundTasks={onSelectBackgroundTasks}
        onSwitchMode={handleModeSwitch}
        onUserOrbitStart={handleUserOrbitStart}
        onCelebrationComplete={onCelebrationComplete}
      />

      <VillageBottomDock
        factoryMode={factoryMode}
        cameraPreset={cameraPreset}
        atmospherePreset={atmospherePreset}
        runningTasksCount={runningTasksCount}
        demoPhaseIndex={demoPhaseIndex}
        demoPlaying={demoPlaying}
        showBuildingLabels={showBuildingLabels}
        onToggleBuildingLabels={() => setShowBuildingLabels((prev) => !prev)}
        onSelectCameraPreset={handleSelectCameraPreset}
        onSelectAtmosphere={setAtmospherePreset}
        onOpenStation={onSelectStation}
        onOpenTasks={onSelectBackgroundTasks}
        onDemoSelectPhase={onDemoSelectPhase}
        onDemoTogglePlay={onDemoTogglePlay}
        onDemoNextStep={() => {
          onDemoNextStep();
        }}
        onDemoReplay={() => {
          onDemoReplay();
          if (DEMO_PIPELINE_PHASES.length > 0) {
            handleSelectCameraPreset('overview');
          }
        }}
      />
    </div>
  );
}
