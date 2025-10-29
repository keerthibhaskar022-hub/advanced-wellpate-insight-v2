import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import type { Point, GridConfig, InhibitorData, WellAddress, ManualLabDataPoint } from '../types';
import { RotateCcwIcon, RotateCwIcon, CropIcon, ResetIcon, CheckIcon, CancelIcon, PlusCircleIcon, TrashIcon, LockIcon } from './icons';


type Step = 
  | 'selectTopLeft' 
  | 'selectTopRight' 
  | 'selectBottomLeft' 
  | 'assignWells';

interface PlateAnalyzerProps {
  imageFile: File;
  onAnalysisComplete: (
    gridConfig: GridConfig,
    rowCount: number,
    colCount: number,
    positiveControlWells: WellAddress[],
    negativeControlWells: WellAddress[],
    inhibitors: InhibitorData[],
    manualLabData: ManualLabDataPoint[] | null,
    imageDataUrl?: string
  ) => void;
  onCancel: () => void;
}

const CONTROL_POSITIVE_KEY = 'CONTROL_POSITIVE';
const CONTROL_NEGATIVE_KEY = 'CONTROL_NEGATIVE';

interface ManualLabDataRow {
  id: number;
  concentration: string;
  avgViability: string;
  stdDev: string;
}

interface InhibitorSetup {
  id: number;
  name: string;
  concentrationUnits: string;
  concentrations: { id: number; value: string }[];
}


export const PlateAnalyzer: React.FC<PlateAnalyzerProps> = ({ imageFile, onAnalysisComplete, onCancel }) => {
  const [originalImageUrl, setOriginalImageUrl] = useState<string>('');
  const [croppedImageUrl, setCroppedImageUrl] = useState<string | null>(null);
  const [rotatedImageUrl, setRotatedImageUrl] = useState<string | null>(null);

  const [step, setStep] = useState<Step>('selectTopLeft');

  const [isCroppingEnabled, setIsCroppingEnabled] = useState(false);
  const [isApplyingCrop, setIsApplyingCrop] = useState(false);
  const [cropRect, setCropRect] = useState<{ start: Point; end: Point } | null>(null);
  const [isRotating, setIsRotating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [topLeftPoint, setTopLeftPoint] = useState<Point | null>(null);
  const [topRightPoint, setTopRightPoint] = useState<Point | null>(null);
  const [bottomLeftPoint, setBottomLeftPoint] = useState<Point | null>(null);

  const [rowCount, setRowCount] = useState(8);
  const [colCount, setColCount] = useState(12);

  const [inhibitors, setInhibitors] = useState<InhibitorSetup[]>([{
    id: 0,
    name: 'Inhibitor 1',
    concentrationUnits: 'nM',
    concentrations: [],
  }]);
  const [nextInhibitorId, setNextInhibitorId] = useState(1);
  const [activeInhibitorId, setActiveInhibitorId] = useState(0);

  const [isDrugInfoLocked, setIsDrugInfoLocked] = useState(false);
  const [wellAssignments, setWellAssignments] = useState<Map<string, WellAddress[]>>(new Map());
  const [activeAssignmentKey, setActiveAssignmentKey] = useState<string | null>(null);
  
  const [manualLabData, setManualLabData] = useState<ManualLabDataRow[]>([]);
  const [nextManualDataId, setNextManualDataId] = useState(0);

  const [crosshair, setCrosshair] = useState<Point | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartPointRef = useRef<Point | null>(null);
  const wasDraggedRef = useRef(false);

  const displayImageUrl = useMemo(() => croppedImageUrl || rotatedImageUrl || originalImageUrl, [croppedImageUrl, rotatedImageUrl, originalImageUrl]);
  const activeInhibitor = useMemo(() => inhibitors.find(i => i.id === activeInhibitorId), [inhibitors, activeInhibitorId]);

  const gridConfig = useMemo((): GridConfig | null => {
    if (!topLeftPoint || !topRightPoint || !bottomLeftPoint || colCount <= 1 || rowCount <= 1) return null;
    return {
        origin: topLeftPoint,
        u: { x: (topRightPoint.x - topLeftPoint.x) / (colCount - 1), y: (topRightPoint.y - topLeftPoint.y) / (colCount - 1) },
        v: { x: (bottomLeftPoint.x - topLeftPoint.x) / (rowCount - 1), y: (bottomLeftPoint.y - topLeftPoint.y) / (rowCount - 1) }
    };
  }, [rowCount, colCount, topLeftPoint, topRightPoint, bottomLeftPoint]);

  const handleResetPoints = useCallback(() => {
    // Aggressive reset: clear all image modifications and calibration state.
    setCroppedImageUrl(null);
    setRotatedImageUrl(null);
    setIsCroppingEnabled(false);
    setCropRect(null);

    setTopLeftPoint(null);
    setTopRightPoint(null);
    setBottomLeftPoint(null);
    
    setWellAssignments(new Map());
    setStep('selectTopLeft');
  }, []);

  useEffect(() => {
    if (imageFile) {
      const url = URL.createObjectURL(imageFile);
      setOriginalImageUrl(url);
      // Ensure a clean state on new image load.
      handleResetPoints();
      return () => URL.revokeObjectURL(url);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageFile]);
  
  const handleRotate = (angleDelta: number) => {
    const sourceUrl = displayImageUrl;
    if (!sourceUrl || isRotating) return;
    setIsRotating(true);
    handleResetPoints();
    const image = new Image();
    image.crossOrigin = "Anonymous";
    image.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) { setIsRotating(false); return; }
        const { width: w, height: h } = image;
        const angleRad = angleDelta * Math.PI / 180;
        const absCos = Math.abs(Math.cos(angleRad));
        const absSin = Math.abs(Math.sin(angleRad));
        const newWidth = w * absCos + h * absSin;
        const newHeight = w * absSin + h * absCos;
        canvas.width = newWidth;
        canvas.height = newHeight;
        ctx.translate(newWidth / 2, newHeight / 2);
        ctx.rotate(angleRad);
        ctx.drawImage(image, -w / 2, -h / 2);
        setCroppedImageUrl(null);
        setRotatedImageUrl(canvas.toDataURL(imageFile.type));
        setIsRotating(false);
    };
    image.onerror = () => { setIsRotating(false); alert("Failed to load image for rotation."); }
    image.src = sourceUrl;
  };

  const getPointFromEvent = (e: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>): Point | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const touch = 'touches' in e ? e.touches[0] : null;
    const clientX = touch ? touch.clientX : (e as React.MouseEvent).clientX;
    const clientY = touch ? touch.clientY : (e as React.MouseEvent).clientY;
    if (typeof clientX === 'undefined' || typeof clientY === 'undefined') return null;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const handleConfirmCrop = async () => {
    if (!cropRect || !imageRef.current) return;
    setIsApplyingCrop(true);
    const image = new Image();
    image.crossOrigin = "Anonymous";
    image.onload = () => {
        const { naturalWidth, naturalHeight } = image;
        const { offsetWidth, offsetHeight } = imageRef.current!;
        const scaleX = naturalWidth / offsetWidth;
        const scaleY = naturalHeight / offsetHeight;
        const normCropRect = {
            x: Math.min(cropRect.start.x, cropRect.end.x) * scaleX,
            y: Math.min(cropRect.start.y, cropRect.end.y) * scaleY,
            width: Math.abs(cropRect.end.x - cropRect.start.x) * scaleX,
            height: Math.abs(cropRect.end.y - cropRect.start.y) * scaleY,
        };
        const canvas = document.createElement('canvas');
        canvas.width = normCropRect.width;
        canvas.height = normCropRect.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { setIsApplyingCrop(false); return; }
        ctx.drawImage(image, normCropRect.x, normCropRect.y, normCropRect.width, normCropRect.height, 0, 0, normCropRect.width, normCropRect.height);
        setCroppedImageUrl(canvas.toDataURL(imageFile.type));
        setRotatedImageUrl(null);
        setIsCroppingEnabled(false);
        setCropRect(null);
        handleResetPoints();
        setIsApplyingCrop(false);
    };
    image.onerror = () => { setIsApplyingCrop(false); alert('Failed to load image for cropping.'); }
    image.src = displayImageUrl;
  };

  const getWellAddressFromPoint = useCallback((point: Point): WellAddress | null => {
    if (!gridConfig) return null;
    const { origin: O, u: U, v: V } = gridConfig;
    const det = U.x * V.y - V.x * U.y;
    if (Math.abs(det) < 1e-6) return null;
    const dP = { x: point.x - O.x, y: point.y - O.y };
    const col = (dP.x * V.y - V.x * dP.y) / det;
    const row = (U.x * dP.y - dP.x * U.y) / det;
    const colIdx = Math.round(col);
    const rowIdx = Math.round(row);
    if (colIdx < 0 || colIdx >= colCount || rowIdx < 0 || rowIdx >= rowCount) return null;
    const center = { x: O.x + colIdx * U.x + rowIdx * V.x, y: O.y + colIdx * U.y + rowIdx * V.y };
    const dist = Math.hypot(point.x - center.x, point.y - center.y);
    const u_mag = Math.hypot(U.x, U.y);
    const v_mag = Math.hypot(V.x, V.y);
    const radius = Math.min(u_mag, v_mag) * 0.5;
    return dist <= radius ? { row: rowIdx, col: colIdx } : null;
  }, [gridConfig, colCount, rowCount]);

  const handleWellClick = useCallback((point: Point) => {
    if (step !== 'assignWells' || !activeAssignmentKey) return;
    const wellAddress = getWellAddressFromPoint(point);
    if (!wellAddress) return;

    setWellAssignments(prev => {
        const newAssignments = new Map<string, WellAddress[]>(prev);
        for (const [key, wells] of newAssignments.entries()) {
            const filteredWells = wells.filter(w => w.row !== wellAddress.row || w.col !== wellAddress.col);
            if (filteredWells.length < wells.length) {
                newAssignments.set(key, filteredWells);
            }
        }
        const currentWells = newAssignments.get(activeAssignmentKey) || [];
        newAssignments.set(activeAssignmentKey, [...currentWells, wellAddress]);
        return newAssignments;
    });
  }, [step, activeAssignmentKey, getWellAddressFromPoint]);
  
  const handleTap = (coords: Point) => {
    if (isCroppingEnabled) return; 

    if (step === 'assignWells') {
        handleWellClick(coords);
        return;
    }

    switch (step) {
      case 'selectTopLeft': setTopLeftPoint(coords); setStep('selectTopRight'); return;
      case 'selectTopRight': setTopRightPoint(coords); setStep('selectBottomLeft'); return;
      case 'selectBottomLeft': setBottomLeftPoint(coords); setStep('assignWells'); return;
    }
  };
  
  const onDragStart = (e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>) => {
    if ('touches' in e) e.stopPropagation();
    const point = getPointFromEvent(e);
    if (!point) return;

    wasDraggedRef.current = false;
    dragStartPointRef.current = point;
    setIsDragging(true);

    if (isCroppingEnabled) setCropRect({ start: point, end: point });
  };

  const onDragMove = (e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>) => {
    if ('touches' in e) { e.preventDefault(); e.stopPropagation(); }
    if (!isDragging) {
      const point = getPointFromEvent(e);
      if (point && !('touches' in e)) setCrosshair(point);
      return;
    }

    const currentPoint = getPointFromEvent(e);
    if (!currentPoint) return;
    
    if (dragStartPointRef.current) {
        const dx = Math.abs(currentPoint.x - dragStartPointRef.current.x);
        const dy = Math.abs(currentPoint.y - dragStartPointRef.current.y);
        if (dx > 5 || dy > 5) {
            wasDraggedRef.current = true;
        }
    }
    
    if (isCroppingEnabled && cropRect) setCropRect({ ...cropRect, end: currentPoint });
  };
  
  const onDragEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);
    setCrosshair(null);
    dragStartPointRef.current = null;

    if (!wasDraggedRef.current) {
        if (isCroppingEnabled) setCropRect(null);
        return;
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // This handler manages all tap actions, which are defined as interactions that weren't drags.
    if (wasDraggedRef.current) return;
    const point = getPointFromEvent(e);
    if (point) {
        handleTap(point);
    }
  };
  
  const onMouseLeave = () => { 
    setCrosshair(null); 
    if (isDragging) onDragEnd(); 
  };

  const getAbsoluteCoords = (relativePoint: Point): Point => {
    if (!imageRef.current) return relativePoint;
    const { naturalWidth, offsetWidth, naturalHeight, offsetHeight } = imageRef.current;
    if (offsetWidth === 0 || offsetHeight === 0) return relativePoint;
    const scaleX = naturalWidth / offsetWidth;
    const scaleY = naturalHeight / offsetHeight;
    return { x: relativePoint.x * scaleX, y: relativePoint.y * scaleY };
  };
  
  const handleAnalyze = () => {
    if (!gridConfig) return;

    const positiveControlWells = wellAssignments.get(CONTROL_POSITIVE_KEY) || [];
    const negativeControlWells = wellAssignments.get(CONTROL_NEGATIVE_KEY) || [];
    if (positiveControlWells.length === 0 || negativeControlWells.length === 0) {
        alert("Please assign at least one well to both positive and negative controls.");
        return;
    }

    const inhibitorsToAnalyze: InhibitorData[] = inhibitors.map(inhibitorSetup => {
        if (!inhibitorSetup.name.trim()) return null;

        const concentrationWellMap: Record<string, WellAddress[]> = {};
        let hasAssignedWells = false;
        inhibitorSetup.concentrations.forEach(c => {
            const key = `inhibitor-${inhibitorSetup.id}-conc-${c.value}`;
            const wells = wellAssignments.get(key);
            if (wells && wells.length > 0 && c.value.trim()) {
                concentrationWellMap[c.value] = wells;
                hasAssignedWells = true;
            }
        });

        if (!hasAssignedWells) return null;

        return {
            name: inhibitorSetup.name,
            concentrationUnits: inhibitorSetup.concentrationUnits,
            concentrationWellMap: concentrationWellMap,
            stats: [], // Calculated in the processor
        };
    }).filter((i): i is InhibitorData => i !== null);


    if (inhibitorsToAnalyze.length === 0) {
        alert("Please assign wells to at least one concentration for at least one inhibitor.");
        return;
    }
    
    const absoluteGridConfig: GridConfig = {
      origin: getAbsoluteCoords(gridConfig.origin),
      u: { x: getAbsoluteCoords({ x: gridConfig.u.x, y: 0 }).x - getAbsoluteCoords({ x: 0, y: 0 }).x, y: getAbsoluteCoords({ x: 0, y: gridConfig.u.y }).y - getAbsoluteCoords({ x: 0, y: 0 }).y },
      v: { x: getAbsoluteCoords({ x: gridConfig.v.x, y: 0 }).x - getAbsoluteCoords({ x: 0, y: 0 }).x, y: getAbsoluteCoords({ x: 0, y: gridConfig.v.y }).y - getAbsoluteCoords({ x: 0, y: 0 }).y }
    };

    const wasImageModified = !!(croppedImageUrl || rotatedImageUrl);
    const analysisDataUrl = wasImageModified ? displayImageUrl : undefined;

    const parsedManualLabData: ManualLabDataPoint[] = manualLabData
      .map(row => ({
        concentration: parseFloat(row.concentration),
        avgViability: parseFloat(row.avgViability),
        stdDev: parseFloat(row.stdDev),
      }))
      .filter(d => !isNaN(d.concentration) && !isNaN(d.avgViability) && !isNaN(d.stdDev));

    onAnalysisComplete( 
      absoluteGridConfig, 
      rowCount, 
      colCount, 
      positiveControlWells, 
      negativeControlWells, 
      inhibitorsToAnalyze, 
      parsedManualLabData.length > 0 ? parsedManualLabData : null,
      analysisDataUrl
    );
  };
  
  const getRectStyle = (rect: {start: Point, end: Point} | null): React.CSSProperties => {
      if (!rect) return { display: 'none' };
      return { position: 'absolute', left: `${Math.min(rect.start.x, rect.end.x)}px`, top: `${Math.min(rect.start.y, rect.end.y)}px`, width: `${Math.abs(rect.end.x - rect.start.x)}px`, height: `${Math.abs(rect.end.y - rect.start.y)}px` };
  };

  const getPointMarker = (point: Point | null, label: string) => {
    if (!point) return null;
    return (
      <div className="absolute transform -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: point.x, top: point.y }}>
        <div className="w-3 h-3 rounded-full bg-red-500 border-2 border-[--color-point-border] shadow-lg"></div>
        <span className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 text-xs bg-black bg-opacity-60 text-white rounded">{label}</span>
      </div>
    );
  };

  const addInhibitor = () => {
    const newId = nextInhibitorId;
    setInhibitors(prev => [...prev, {
      id: newId,
      name: `Inhibitor ${prev.length + 1}`,
      concentrationUnits: 'nM',
      concentrations: [],
    }]);
    setActiveInhibitorId(newId);
    setNextInhibitorId(prev => prev + 1);
  };

  const removeInhibitor = (idToRemove: number) => {
    const inhibitorToRemove = inhibitors.find(i => i.id === idToRemove);
    if (inhibitorToRemove) {
        setWellAssignments(prev => {
            const newAssignments = new Map(prev);
            inhibitorToRemove.concentrations.forEach(conc => {
                if (conc.value) {
                    newAssignments.delete(`inhibitor-${idToRemove}-conc-${conc.value}`);
                }
            });
            return newAssignments;
        });
    }

    setInhibitors(prev => prev.filter(i => i.id !== idToRemove));
    if (activeInhibitorId === idToRemove) {
        const firstRemainingId = inhibitors.find(i => i.id !== idToRemove)?.id;
        setActiveInhibitorId(firstRemainingId ?? -1);
    }
  };

  const updateInhibitor = (id: number, field: 'name' | 'concentrationUnits', value: string) => {
      setInhibitors(prev => prev.map(i => i.id === id ? { ...i, [field]: value } : i));
  };
  
  const addConcentration = () => {
    if (!activeInhibitor) return;
    setInhibitors(prev => prev.map(i => {
        if (i.id === activeInhibitorId) {
            const nextId = (i.concentrations[i.concentrations.length - 1]?.id ?? -1) + 1;
            return { ...i, concentrations: [...i.concentrations, { id: nextId, value: '' }] };
        }
        return i;
    }));
  };

  const updateConcentration = (concId: number, value: string) => {
    if (!activeInhibitor) return;
    setInhibitors(prev => prev.map(i => {
        if (i.id === activeInhibitorId) {
            return { ...i, concentrations: i.concentrations.map(c => c.id === concId ? { ...c, value } : c) };
        }
        return i;
    }));
  };

  const removeConcentration = (concId: number, concValue: string) => {
    if (!activeInhibitor) return;
    if (concValue) {
        const key = `inhibitor-${activeInhibitorId}-conc-${concValue}`;
        setWellAssignments(prev => {
            const newAssignments = new Map(prev);
            newAssignments.delete(key);
            return newAssignments;
        });
    }
    setInhibitors(prev => prev.map(i => {
        if (i.id === activeInhibitorId) {
            return { ...i, concentrations: i.concentrations.filter(c => c.id !== concId) };
        }
        return i;
    }));
  };
  
  const addManualLabDataRow = () => {
    setManualLabData(prev => [...prev, { id: nextManualDataId, concentration: '', avgViability: '', stdDev: '' }]);
    setNextManualDataId(prev => prev + 1);
  };

  const updateManualLabData = (index: number, field: keyof Omit<ManualLabDataRow, 'id'>, value: string) => {
      setManualLabData(prev => {
          const newData = [...prev];
          newData[index] = { ...newData[index], [field]: value };
          return newData;
      });
  };

  const removeManualLabData = (index: number) => {
      setManualLabData(prev => prev.filter((_, i) => i !== index));
  };

  const renderCurrentStep = () => {
    if (step === 'assignWells') return <p>Assign wells to controls and concentrations.</p>;
    switch (step) {
      case 'selectTopLeft': return <p>Click the center of the <b>top-left</b> well (A1).</p>;
      case 'selectTopRight': return <p>Click the center of the <b>top-right</b> well (e.g., A12).</p>;
      case 'selectBottomLeft': return <p>Click the center of the <b>bottom-left</b> well (e.g., H1).</p>;
    }
    return null;
  };
  
  const isGridDefined = !!gridConfig;

  return (
    <div className="flex flex-col lg:flex-row gap-8">
      <div className="flex-1 flex flex-col items-center">
        <div className="w-full flex justify-between items-center mb-2">
            <h2 className="text-xl font-bold">Grid Definition</h2>
            <div className="flex gap-2">
                <button title="Rotate Left" onClick={() => handleRotate(-90)} disabled={isRotating} className="p-2 bg-[--color-button-secondary-bg] rounded-lg hover:bg-[--color-button-secondary-hover-bg] disabled:opacity-50 transition-colors"><RotateCcwIcon className="w-5 h-5" /></button>
                <button title="Rotate Right" onClick={() => handleRotate(90)} disabled={isRotating} className="p-2 bg-[--color-button-secondary-bg] rounded-lg hover:bg-[--color-button-secondary-hover-bg] disabled:opacity-50 transition-colors"><RotateCwIcon className="w-5 h-5" /></button>
                <button title={isCroppingEnabled ? 'Cancel Crop' : 'Crop Image'} onClick={() => { setIsCroppingEnabled(!isCroppingEnabled); setCropRect(null); }} className={`p-2 rounded-lg transition-colors ${isCroppingEnabled ? 'bg-blue-500 text-white' : 'bg-[--color-button-secondary-bg] hover:bg-[--color-button-secondary-hover-bg]'}`}><CropIcon className="w-5 h-5" /></button>
            </div>
        </div>
        <div className="w-full p-2 mb-2 text-center bg-[--color-background-tertiary] rounded-lg">
            <div className="text-sm font-semibold">{renderCurrentStep()}</div>
        </div>
        <div className="w-full relative">
          <div
            ref={containerRef}
            className="relative inline-block cursor-crosshair"
            onMouseDown={onDragStart}
            onMouseMove={onDragMove}
            onMouseUp={onDragEnd}
            onMouseLeave={onMouseLeave}
            onClick={handleClick}
            onTouchStart={onDragStart}
            onTouchMove={onDragMove}
            onTouchEnd={onDragEnd}
          >
            {displayImageUrl ? (
              <img
                ref={imageRef}
                src={displayImageUrl}
                alt="Well Plate"
                className="block w-full object-contain"
                style={{
                    imageRendering: 'high-quality',
                    ...((isApplyingCrop || isRotating) && { filter: 'blur(4px) brightness(0.8)' })
                } as unknown as React.CSSProperties}
                onLoad={handleResetPoints}
              />
            ) : (
              <div className="w-full h-64 bg-gray-200 flex items-center justify-center">Loading...</div>
            )}

            {/* Overlays */}
            <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
                {cropRect && (
                    <div style={{ ...getRectStyle(cropRect), border: '2px dashed #007bff', backgroundColor: 'rgba(0, 123, 255, 0.2)' }} />
                )}
                
                {gridConfig && step === 'assignWells' && (
                    <svg width="100%" height="100%" className="overflow-visible">
                      {Array.from({ length: rowCount }).flatMap((_, r) =>
                        Array.from({ length: colCount }).map((_, c) => {
                          const { x, y } = gridConfig.origin;
                          const { x: ux, y: uy } = gridConfig.u;
                          const { x: vx, y: vy } = gridConfig.v;
                          const cx = x + c * ux + r * vx;
                          const cy = y + c * uy + r * vy;
                          const radius = Math.min(Math.hypot(ux, uy), Math.hypot(vx, vy)) * 0.4;
                          
                          let wellColor = 'rgba(255, 255, 255, 0.3)';
                          let strokeColor = '#3B82F6';
                          
                          const assignedKey = [...wellAssignments.entries()].find(([_, wells]) => wells.some(w => w.row === r && w.col === c))?.[0];

                          if (assignedKey === CONTROL_POSITIVE_KEY) strokeColor = '#10B981';
                          else if (assignedKey === CONTROL_NEGATIVE_KEY) strokeColor = '#EF4444';
                          else if (assignedKey && assignedKey.startsWith('inhibitor-')) strokeColor = '#F59E0B';
                          
                          const isActive = assignedKey === activeAssignmentKey;
                          const isConcentration = assignedKey && assignedKey.startsWith('inhibitor-');
                          const concentrationValue = isConcentration ? assignedKey.split('-conc-')[1] : null;

                          return (
                            <g key={`${r}-${c}`}>
                              <circle cx={cx} cy={cy} r={radius} fill={isActive ? 'rgba(255, 255, 0, 0.4)' : wellColor} stroke={strokeColor} strokeWidth={isActive ? 3 : 1.5} strokeDasharray={assignedKey ? '' : '3 3'} />
                              {isConcentration && concentrationValue && (
                                <text
                                  x={cx}
                                  y={cy}
                                  textAnchor="middle"
                                  dominantBaseline="central"
                                  fontSize={radius * 0.4}
                                  fill="var(--color-text-primary)"
                                  className="pointer-events-none font-sans font-semibold"
                                >
                                  {concentrationValue}
                                </text>
                              )}
                            </g>
                          );
                        })
                      )}
                    </svg>
                )}
                
                {getPointMarker(topLeftPoint, 'A1')}
                {getPointMarker(topRightPoint, `A${colCount}`)}
                {getPointMarker(bottomLeftPoint, `${String.fromCharCode(65 + rowCount - 1)}1`)}

                {crosshair && !isDragging && step !== 'assignWells' && (
                  <>
                    <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
                      <div style={{ position: 'absolute', top: 0, bottom: 0, left: crosshair.x, width: '1px', backgroundColor: 'var(--color-crosshair)' }} />
                      <div style={{ position: 'absolute', left: 0, right: 0, top: crosshair.y, height: '1px', backgroundColor: 'var(--color-crosshair)' }} />
                    </div>
                  </>
                )}
            </div>
          </div>
          {isCroppingEnabled && cropRect && (
            <div className="absolute bottom-2 right-2 flex gap-2">
                <button onClick={handleConfirmCrop} disabled={isApplyingCrop} className="flex items-center gap-1 px-3 py-1 bg-green-500 text-white rounded shadow hover:bg-green-600 disabled:bg-green-300"><CheckIcon className="w-4 h-4" />Confirm</button>
                <button onClick={() => { setIsCroppingEnabled(false); setCropRect(null); }} className="flex items-center gap-1 px-3 py-1 bg-red-500 text-white rounded shadow hover:bg-red-600"><CancelIcon className="w-4 h-4" />Cancel</button>
            </div>
          )}
        </div>
         <div className="w-full flex justify-end items-center mt-2 p-2 bg-[--color-background-tertiary] rounded-b-lg">
            <button onClick={handleResetPoints} title="Reset Grid" className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-[--color-button-secondary-bg] rounded-lg hover:bg-[--color-button-secondary-hover-bg] transition-colors"><ResetIcon className="w-4 h-4" />Reset Grid</button>
        </div>
      </div>

      <div className="w-full lg:w-96 flex flex-col gap-4">
        {/* Step 1: Plate Dimensions */}
        <div className="p-4 border rounded-lg bg-[--color-background-secondary]">
            <h3 className="font-bold mb-2">1. Plate Dimensions</h3>
            <div className="flex gap-4">
                <label className="flex-1">Rows: <input type="number" value={rowCount} onChange={e => setRowCount(parseInt(e.target.value, 10) || 0)} min="1" className="w-full mt-1 p-2 border rounded bg-[--color-input-background] border-[--color-input-border]" /></label>
                <label className="flex-1">Cols: <input type="number" value={colCount} onChange={e => setColCount(parseInt(e.target.value, 10) || 0)} min="1" className="w-full mt-1 p-2 border rounded bg-[--color-input-background] border-[--color-input-border]" /></label>
            </div>
        </div>
        
        {/* Step 2: Experiment Setup */}
        <div className={`p-4 border rounded-lg bg-[--color-background-secondary] transition-opacity ${!isGridDefined ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="flex justify-between items-center mb-2">
              <h3 className="font-bold">2. Experiment Setup</h3>
              <button onClick={() => setIsDrugInfoLocked(!isDrugInfoLocked)} className="p-1.5 rounded-md hover:bg-[--color-background-tertiary-hover]">
                  <LockIcon className={`w-5 h-5 ${isDrugInfoLocked ? 'text-[--color-accent-secondary]' : 'text-[--color-text-muted]'}`} />
              </button>
            </div>
            <div className="space-y-3 max-h-60 overflow-y-auto pr-2">
                {inhibitors.map((inhibitor) => (
                    <div key={inhibitor.id} onClick={() => setActiveInhibitorId(inhibitor.id)} className={`p-3 border-2 rounded-lg cursor-pointer transition-all ${activeInhibitorId === inhibitor.id ? 'border-[--color-accent-secondary] bg-[--color-background-accent]' : 'border-transparent bg-[--color-background-tertiary]'}`}>
                        <div className="flex justify-between items-center mb-2">
                            <p className="font-semibold text-sm">{inhibitor.name || `Inhibitor ${inhibitor.id+1}`}</p>
                            {inhibitors.length > 1 && (
                                <button
                                    onClick={(e) => { e.stopPropagation(); removeInhibitor(inhibitor.id); }}
                                    disabled={isDrugInfoLocked}
                                    className="text-[--color-text-muted] hover:text-red-500 p-1 disabled:opacity-50 disabled:hover:text-[--color-text-muted]"
                                >
                                    <TrashIcon className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                        <div className="space-y-2">
                            <input type="text" placeholder="Inhibitor Name" value={inhibitor.name} onChange={e => updateInhibitor(inhibitor.id, 'name', e.target.value)} disabled={isDrugInfoLocked} className="w-full p-2 border rounded bg-[--color-input-background] border-[--color-input-border] disabled:bg-[--color-background-tertiary]" />
                            <select value={inhibitor.concentrationUnits} onChange={e => updateInhibitor(inhibitor.id, 'concentrationUnits', e.target.value)} disabled={isDrugInfoLocked} className="w-full p-2 border rounded bg-[--color-input-background] border-[--color-input-border] disabled:bg-[--color-background-tertiary]">
                              <option value="nM">nM</option>
                              <option value="µM">µM</option>
                              <option value="mM">mM</option>
                            </select>
                        </div>
                    </div>
                ))}
            </div>
            <button onClick={addInhibitor} disabled={isDrugInfoLocked} className="w-full flex items-center justify-center gap-2 p-2 mt-3 text-sm text-[--color-accent-secondary] hover:text-[--color-accent-primary] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"><PlusCircleIcon className="w-5 h-5" /> Add Inhibitor</button>
        </div>

        {/* Step 3: Well Assignment */}
        <div className={`p-4 border rounded-lg bg-[--color-background-secondary] transition-opacity ${(isGridDefined && isDrugInfoLocked) ? '' : 'opacity-50 pointer-events-none'}`}>
          <h3 className="font-bold mb-3">3. Assign Wells</h3>
          <div className="space-y-2">
              <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
                {/* Controls */}
                <div onClick={() => setActiveAssignmentKey(CONTROL_POSITIVE_KEY)} className={`p-2 rounded cursor-pointer border-2 transition-colors ${activeAssignmentKey === CONTROL_POSITIVE_KEY ? 'border-green-500 bg-green-500/10' : 'border-transparent bg-[--color-background-tertiary] hover:bg-[--color-background-tertiary-hover]'}`}>Positive Control <span className="text-xs text-[--color-text-muted]">({wellAssignments.get(CONTROL_POSITIVE_KEY)?.length || 0} wells)</span></div>
                <div onClick={() => setActiveAssignmentKey(CONTROL_NEGATIVE_KEY)} className={`p-2 rounded cursor-pointer border-2 transition-colors ${activeAssignmentKey === CONTROL_NEGATIVE_KEY ? 'border-red-500 bg-red-500/10' : 'border-transparent bg-[--color-background-tertiary] hover:bg-[--color-background-tertiary-hover]'}`}>Negative Control <span className="text-xs text-[--color-text-muted]">({wellAssignments.get(CONTROL_NEGATIVE_KEY)?.length || 0} wells)</span></div>
                <hr className="my-2 border-[--color-border-secondary]" />
                {/* Concentrations */}
                <p className="text-sm font-semibold text-center text-[--color-text-muted]">{activeInhibitor?.name || 'Select Inhibitor'}</p>
                {activeInhibitor?.concentrations.map((conc) => {
                    const key = `inhibitor-${activeInhibitorId}-conc-${conc.value}`;
                    return (
                        <div key={conc.id} className={`flex items-center gap-2 p-2 rounded border-2 transition-colors ${activeAssignmentKey === key ? 'border-orange-500 bg-orange-500/10' : 'border-transparent bg-[--color-background-tertiary]'}`}>
                            <div className="flex-1" onClick={() => conc.value && setActiveAssignmentKey(key)}>
                                <input
                                  type="number"
                                  placeholder="Concentration"
                                  value={conc.value}
                                  onChange={e => updateConcentration(conc.id, e.target.value)}
                                  className="w-full p-1 border rounded bg-[--color-input-background] border-[--color-input-border]"
                                />
                                <span className="text-xs text-[--color-text-muted] ml-1">({wellAssignments.get(key)?.length || 0} wells)</span>
                            </div>
                            <button onClick={() => removeConcentration(conc.id, conc.value)} className="text-[--color-text-muted] hover:text-red-500 p-1"><TrashIcon className="w-5 h-5" /></button>
                        </div>
                    );
                })}
              </div>
              <button onClick={addConcentration} className="w-full flex items-center justify-center gap-2 p-2 mt-2 text-sm text-[--color-accent-secondary] hover:text-[--color-accent-primary] font-semibold"><PlusCircleIcon className="w-5 h-5" /> Add Concentration</button>
          </div>
          <div className="mt-4">
            <h4 className="font-semibold text-sm mb-2">Manual Lab Data (Optional)</h4>
            <div className="space-y-2 max-h-40 overflow-y-auto pr-2 border-t border-b py-2 border-[--color-border-secondary]">
              {manualLabData.map((data, index) => (
                <div key={data.id} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center">
                  <input type="number" placeholder="Conc." value={data.concentration} onChange={(e) => updateManualLabData(index, 'concentration', e.target.value)} className="w-full p-1 text-xs border rounded bg-[--color-input-background] border-[--color-input-border]" />
                  <input type="number" placeholder="Avg. Via." value={data.avgViability} onChange={(e) => updateManualLabData(index, 'avgViability', e.target.value)} className="w-full p-1 text-xs border rounded bg-[--color-input-background] border-[--color-input-border]" />
                  <input type="number" placeholder="Std. Dev." value={data.stdDev} onChange={(e) => updateManualLabData(index, 'stdDev', e.target.value)} className="w-full p-1 text-xs border rounded bg-[--color-input-background] border-[--color-input-border]" />
                  <button onClick={() => removeManualLabData(index)} aria-label="Remove data point" className="text-[--color-text-muted] hover:text-red-500 p-1"><TrashIcon className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <button onClick={addManualLabDataRow} className="w-full flex items-center justify-center gap-2 p-1 mt-2 text-sm text-[--color-accent-secondary] hover:text-[--color-accent-primary] font-semibold"><PlusCircleIcon className="w-5 h-5" /> Add Data Point</button>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-4 pt-4">
          <button onClick={onCancel} className="flex-1 px-4 py-3 bg-[--color-button-secondary-bg] text-[--color-button-secondary-text] font-bold rounded-lg shadow-sm hover:bg-[--color-button-secondary-hover-bg] transition-colors">Cancel</button>
          <button onClick={handleAnalyze} disabled={!isGridDefined || !isDrugInfoLocked} className="flex-1 px-4 py-3 bg-[--color-accent-primary] text-[--color-accent-primary-text] font-bold rounded-lg shadow-sm hover:bg-[--color-accent-primary-hover] transition-colors disabled:opacity-50 disabled:cursor-not-allowed">Analyze Plate</button>
        </div>
      </div>
    </div>
  );
};
