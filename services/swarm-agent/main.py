import asyncio
import json
import os
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Synapes Swarm Agent Orchestrator", version="7.1.0")


class WritersRoomRequest(BaseModel):
    topic: str = Field(..., min_length=2)
    flow_id: str = "3d_animation_kids"
    duration_sec: int = 60
    comfyui_worker_url: Optional[str] = None


class WhisperAlignRequest(BaseModel):
    narration_text: str
    total_duration_sec: float = 12.0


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
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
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


@app.post("/api/swarm/writers-room")
async def orchestrate_writers_room(req: WritersRoomRequest):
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
        "rubricCriticScore": rubric_score,
        "scenes": scenes,
        "ffmpegMuxCommand": ffmpeg_mux_cmd,
        "comfyWorkerUrl": req.comfyui_worker_url or os.getenv("COMFYUI_WORKER_URL", ""),
    }


@app.post("/api/swarm/whisper-timestamps")
async def align_word_timestamps(req: WhisperAlignRequest):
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
    return {"wordCount": len(timings), "totalDurationSec": req.total_duration_sec, "words": timings}
