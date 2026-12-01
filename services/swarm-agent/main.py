import asyncio
import base64
import hmac
import ipaddress
import json
import os
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Synapes Swarm Agent Orchestrator", version="7.1.0")


def verify_swarm_token(
    authorization: Optional[str] = Header(default=None),
    x_swarm_token: Optional[str] = Header(default=None),
) -> None:
    expected = os.getenv("SWARM_INTERNAL_TOKEN", "").strip()
    is_prod = os.getenv("NODE_ENV", "").strip().lower() == "production" or os.getenv("SWARM_ENV", "").strip().lower() == "production"
    if not expected:
        if is_prod:
            raise HTTPException(
                status_code=503,
                detail="Swarm orchestrator misconfigured: SWARM_INTERNAL_TOKEN is required in production",
            )
        return
    if is_prod and len(expected) < 16:
        raise HTTPException(
            status_code=503,
            detail="Swarm orchestrator misconfigured: SWARM_INTERNAL_TOKEN too weak",
        )
    provided = ""
    if authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()
    elif x_swarm_token:
        provided = x_swarm_token.strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Unauthorized swarm orchestrator request")


def _validate_safe_worker_url(raw_url: Optional[str]) -> str:
    clean = (raw_url or "").strip()
    if not clean:
        return ""
    parsed = urllib.parse.urlparse(clean)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="comfyui_worker_url must be a valid https:// URL")
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith((".local", ".internal")):
        raise HTTPException(status_code=403, detail="Private/local worker URLs are blocked")
    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved:
            raise HTTPException(status_code=403, detail="Private/reserved worker IP is blocked")
    except ValueError:
        pass
    return clean


class WritersRoomRequest(BaseModel):
    topic: str = Field(..., min_length=2)
    flow_id: str = "3d_animation_kids"
    duration_sec: int = 60
    comfyui_worker_url: Optional[str] = None


class WhisperAlignRequest(BaseModel):
    narration_text: str
    total_duration_sec: float = 12.0
    audio_base64: Optional[str] = None
    language: Optional[str] = None


def _call_litellm_writers_room(
    base_url: str, topic: str, flow_id: str, duration_sec: int
) -> Optional[Dict[str, Any]]:
    endpoint = f"{base_url.rstrip('/')}/chat/completions"
    scene_count = 5 if duration_sec >= 90 else 4
    per_scene = max(4, round(duration_sec / scene_count))
    system_prompt = (
        "You are the Synapes 4-Agent Writers Room (Story Architect, Cinematographer, Critic, Foley). "
        "Return strict JSON: {\"rubricCriticScore\": <int 0-100>, \"scenes\": [{\"sceneIndex\": <int>, "
        "\"beat\": <str>, \"durationSec\": <int>, \"cameraDirective\": <str>, \"narration\": <str>, \"foleyCue\": <str>}]}"
    )
    user_prompt = (
        f"Topic: {topic}\nFlow: {flow_id}\nTotalDurationSec: {duration_sec}\n"
        f"Create {scene_count} scenes (~{per_scene}s each) with concrete narration and camera cues."
    )
    payload = json.dumps(
        {
            "model": os.getenv("LITELLM_WRITERS_MODEL", "writers-room-architect"),
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "response_format": {"type": "json_object"},
            "temperature": 0.4,
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    litellm_key = os.getenv("LITELLM_MASTER_KEY", "").strip()
    if litellm_key:
        headers["Authorization"] = f"Bearer {litellm_key}"
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
    data = json.loads(raw)
    content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    parsed = json.loads(content) if content else None
    if isinstance(parsed, dict) and isinstance(parsed.get("scenes"), list) and len(parsed["scenes"]) > 0:
        return parsed
    return None


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "service": "swarm-orchestrator",
        "litellm_base_url": os.getenv("LITELLM_BASE_URL", "http://litellm:4000"),
        "comfyui_configured": bool(os.getenv("COMFYUI_WORKER_URL", "").strip()),
    }


@app.post("/api/swarm/writers-room", dependencies=[Depends(verify_swarm_token)])
async def orchestrate_writers_room(req: WritersRoomRequest):
    if req.comfyui_worker_url:
        _validate_safe_worker_url(req.comfyui_worker_url)
    clean_topic = req.topic.strip()
    if not clean_topic:
        raise HTTPException(status_code=400, detail="Topic must not be empty.")

    litellm_url = os.getenv("LITELLM_BASE_URL", "").strip()
    llm_result: Optional[Dict[str, Any]] = None
    mode = "deterministic_fallback"
    if litellm_url:
        try:
            llm_result = await asyncio.to_thread(
                _call_litellm_writers_room, litellm_url, clean_topic, req.flow_id, req.duration_sec
            )
            if llm_result:
                mode = "litellm_live"
        except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError):
            llm_result = None

    if llm_result:
        scenes = llm_result["scenes"]
        rubric_score = int(llm_result.get("rubricCriticScore", 90))
    else:
        scene_count = 5 if req.duration_sec >= 90 else 4
        per_scene = max(4, round(req.duration_sec / scene_count))
        beats = ["Hook", "Setup", "Escalation", "Climax", "Resolution"][:scene_count]
        scenes = [
            {
                "sceneIndex": idx,
                "beat": beat,
                "durationSec": per_scene,
                "cameraDirective": "35mm Dolly-In Warm Rim Light" if req.flow_id == "3d_animation_kids" else "50mm Clean Broadcast",
                "narration": f"[{beat}] Scene {idx} for topic: {clean_topic}",
                "foleyCue": f"beat-sync-bar-{idx}",
            }
            for idx, beat in enumerate(beats, start=1)
        ]
        rubric_score = 0

    ffmpeg_mux_cmd = [
        "ffmpeg",
        "-y",
        "-i",
        "visual_master.mp4",
        "-i",
        "voice_with_sfx.aac",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "final_master.mp4",
    ]

    return {
        "topic": clean_topic,
        "flowId": req.flow_id,
        "mode": mode,
        "llmUsed": bool(llm_result),
        "ffmpegExecuted": False,
        "warning": (
            ""
            if llm_result
            else "LiteLLM unavailable or unconfigured; returning deterministic template scenes (not LLM-generated)."
        ),
        "rubricCriticScore": rubric_score,
        "scenes": scenes,
        "ffmpegMuxCommand": ffmpeg_mux_cmd,
        "comfyWorkerUrl": req.comfyui_worker_url or os.getenv("COMFYUI_WORKER_URL", ""),
    }


def _run_faster_whisper_align(audio_bytes: bytes, language: Optional[str]) -> Optional[List[Dict[str, Any]]]:
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError:
        return None
    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name
        model_name = os.getenv("WHISPER_MODEL_SIZE", "base")
        model = WhisperModel(model_name, device=os.getenv("WHISPER_DEVICE", "cpu"), compute_type="int8")
        segments, _info = model.transcribe(tmp_path, language=language or None, word_timestamps=True)
        timings: List[Dict[str, Any]] = []
        for seg in segments:
            for w in getattr(seg, "words", None) or []:
                word_txt = str(getattr(w, "word", "")).strip()
                if word_txt:
                    timings.append(
                        {
                            "word": word_txt,
                            "startSec": round(float(w.start), 3),
                            "endSec": round(float(w.end), 3),
                        }
                    )
        return timings if timings else None
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@app.post("/api/swarm/whisper-timestamps", dependencies=[Depends(verify_swarm_token)])
async def align_word_timestamps(req: WhisperAlignRequest):
    if req.audio_base64:
        try:
            raw_b64 = req.audio_base64.split(",", 1)[-1].strip()
            audio_bytes = base64.b64decode(raw_b64, validate=True)
            if len(audio_bytes) > 64:
                whisper_words = await asyncio.to_thread(_run_faster_whisper_align, audio_bytes, req.language)
                if whisper_words:
                    return {
                        "mode": "faster_whisper_asr",
                        "whisperUsed": True,
                        "warning": "",
                        "wordCount": len(whisper_words),
                        "totalDurationSec": whisper_words[-1]["endSec"],
                        "words": whisper_words,
                    }
        except Exception:
            pass

    words: List[str] = [w for w in req.narration_text.strip().split() if w]
    if not words:
        raise HTTPException(status_code=400, detail="narration_text must contain words.")
    step = req.total_duration_sec / len(words)
    timings = [
        {
            "word": word,
            "startSec": round(i * step, 3),
            "endSec": round((i + 1) * step, 3),
        }
        for i, word in enumerate(words)
    ]
    return {
        "mode": "linear_word_estimation",
        "whisperUsed": False,
        "warning": "Uniform word-rate estimation only (no Whisper ASR audio alignment model is loaded in this service).",
        "wordCount": len(timings),
        "totalDurationSec": req.total_duration_sec,
        "words": timings,
    }
