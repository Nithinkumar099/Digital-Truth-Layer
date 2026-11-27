import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  FileAudio,
  FileImage,
  FileVideo,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { formatBytes } from "../utils/crypto";

interface MediaUploadZoneProps {
  mode: "image" | "video" | "audio";
  disabled?: boolean;
  onVerify: (file: File, previewUrl: string) => void;
}

const CONFIG = {
  image: {
    label: "Image",
    description: "Runs EXIF inspection, Error Level Analysis (ELA), and multimodal fact-checking.",
    accept: ".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif,image/*",
    allowedExts: [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff", ".tif"],
    maxMb: 15,
    Icon: FileImage,
    hint: "Supports JPG, PNG, WebP, BMP, TIFF up to 15 MB",
  },
  video: {
    label: "Video",
    description: "Samples evenly spaced keyframes via OpenCV and checks deepfake & temporal artifacts.",
    accept: ".mp4,.mov,.avi,.mkv,.webm,.m4v,video/*",
    allowedExts: [".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"],
    maxMb: 100,
    Icon: FileVideo,
    hint: "Supports MP4, MOV, AVI, MKV, WebM up to 100 MB",
  },
  audio: {
    label: "Audio",
    description: "Transcribes speech, fact-checks spoken claims, and checks for AI voice cloning.",
    accept: ".mp3,.wav,.m4a,audio/*",
    allowedExts: [".mp3", ".wav", ".m4a"],
    maxMb: 25,
    Icon: FileAudio,
    hint: "Supports MP3, WAV, M4A up to 25 MB",
  },
};

export function MediaUploadZone({
  mode,
  disabled = false,
  onVerify,
}: MediaUploadZoneProps) {
  const cfg = CONFIG[mode];
  const Icon = cfg.Icon;
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Reset state when switching between Image and Video tabs
  useEffect(() => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setValidationError(null);
  }, [mode]);

  const validateAndSelect = (file: File | undefined) => {
    if (!file) return;
    setValidationError(null);

    const extMatch = file.name.toLowerCase().match(/\.[^.]+$/);
    const ext = extMatch ? extMatch[0] : "";
    const mimeOk = file.type.startsWith(`${mode}/`);
    const extOk = cfg.allowedExts.includes(ext);

    if (!mimeOk && !extOk) {
      setValidationError(
        `Unsupported file format (${ext || file.type || "unknown"}). ${cfg.hint}.`
      );
      return;
    }

    const maxBytes = cfg.maxMb * 1024 * 1024;
    if (file.size === 0) {
      setValidationError("Selected file is empty (0 bytes).");
      return;
    }
    if (file.size > maxBytes) {
      setValidationError(
        `File size (${formatBytes(file.size)}) exceeds the ${cfg.maxMb} MB limit.`
      );
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(url);
  };

  const handleClear = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setValidationError(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="cyber-card p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-white">
            {cfg.label} Forensic Verification
          </h2>
          <p className="text-xs text-slate-400">{cfg.description}</p>
        </div>
        {selectedFile && (
          <button
            type="button"
            onClick={handleClear}
            disabled={disabled}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Dropzone */}
      {!selectedFile ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            validateAndSelect(e.dataTransfer.files?.[0]);
          }}
          onClick={() => !disabled && inputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition ${
            dragOver
              ? "border-emerald-400 bg-emerald-500/10"
              : "border-slate-700/80 bg-slate-950/50 hover:border-slate-500 hover:bg-slate-900/50"
          }`}
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-900">
            <UploadCloud className="h-6 w-6 text-emerald-400" />
          </div>
          <p className="text-sm font-medium text-slate-200">
            Drag &amp; drop a {mode} file here, or{" "}
            <span className="text-emerald-400 underline underline-offset-2">browse</span>
          </p>
          <p className="mt-1.5 text-xs text-slate-500">{cfg.hint}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Live Preview */}
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/80 p-3">
            {mode === "image" && previewUrl && (
              <img
                src={previewUrl}
                alt={selectedFile.name}
                className="mx-auto max-h-72 rounded-lg object-contain"
              />
            )}
            {mode === "video" && previewUrl && (
              <video
                src={previewUrl}
                controls
                className="mx-auto max-h-72 w-full rounded-lg bg-black"
              />
            )}
            {mode === "audio" && previewUrl && (
              <div className="flex flex-col items-center gap-3 py-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10">
                  <FileAudio className="h-6 w-6 text-cyan-400" />
                </div>
                <audio src={previewUrl} controls className="w-full max-w-lg" />
              </div>
            )}
          </div>

          {/* File details & Verify CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div className="flex items-center gap-3">
              <Icon className="h-5 w-5 text-cyan-400" />
              <div>
                <p className="max-w-[240px] truncate text-sm font-medium text-slate-200 sm:max-w-md">
                  {selectedFile.name}
                </p>
                <p className="font-mono text-xs text-slate-400">
                  {formatBytes(selectedFile.size)} · {selectedFile.type || mode}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => previewUrl && onVerify(selectedFile, previewUrl)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              Verify {cfg.label}
            </button>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={cfg.accept}
        onChange={(e) => validateAndSelect(e.target.files?.[0])}
        className="hidden"
      />

      {validationError && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  );
}
