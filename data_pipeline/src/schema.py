from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field, model_validator

Difficulty = Literal["normal", "hard", "extreme"]
PartOfSpeech = Literal["n", "v", "a", "r"]
QuestionType = Literal["meaning", "fill_blank", "relation"]
RelationType = Literal["synonym", "antonym"]
SourceKind = Literal["wordnet", "manual", "community"]
RewrittenBy = Literal["rule", "llm", "human"]


class Choice(BaseModel):
    id: str = Field(min_length=1, max_length=8)
    text: str = Field(min_length=1, max_length=40)
    reading: str | None = None


class QuestionSource(BaseModel):
    kind: SourceKind
    synsetId: str | None = None
    rewrittenBy: RewrittenBy | None = None


class BaseQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    difficulty: Difficulty
    stageId: str = Field(min_length=1, max_length=32)
    role: Literal["normal", "boss"] = "normal"
    pos: PartOfSpeech
    targetWord: str = Field(min_length=1, max_length=24)
    reading: str | None = None
    prompt: str = Field(min_length=1, max_length=120)
    choices: list[Choice] = Field(min_length=4, max_length=4)
    answerId: str
    explanation: str = Field(min_length=1, max_length=80)
    timeLimitMs: int | None = Field(default=None, ge=3000, le=30000)
    tags: list[str] = Field(default_factory=list)
    source: QuestionSource | None = None

    @model_validator(mode="after")
    def check_choices_integrity(self) -> "BaseQuestion":
        ids = [c.id for c in self.choices]
        texts = [c.text.strip() for c in self.choices]
        if len(set(ids)) != 4:
            raise ValueError(f"[{self.id}] choice.id が重複しています: {ids}")
        if self.answerId not in ids:
            raise ValueError(f"[{self.id}] answerId({self.answerId}) が choices にありません")
        if len(set(texts)) != 4:
            raise ValueError(f"[{self.id}] choice.text が重複しています: {texts}")
        return self


class MeaningQuestion(BaseQuestion):
    type: Literal["meaning"] = "meaning"


class FillBlankQuestion(BaseQuestion):
    type: Literal["fill_blank"] = "fill_blank"

    @model_validator(mode="after")
    def check_blank_and_spoiler(self) -> "FillBlankQuestion":
        if self.prompt.count("{{blank}}") != 1:
            raise ValueError(
                f"[{self.id}] fill_blank は '{{{{blank}}}}' をちょうど1つ含む必要があります"
            )
        answer_text = next(c.text for c in self.choices if c.id == self.answerId)
        if answer_text in self.prompt:
            raise ValueError(f"[{self.id}] 正解語 '{answer_text}' が問題文中に露出しています")
        if self.targetWord in self.prompt:
            raise ValueError(
                f"[{self.id}] targetWord '{self.targetWord}' が問題文中に露出しています"
            )
        return self


class RelationQuestion(BaseQuestion):
    type: Literal["relation"] = "relation"
    relationType: RelationType


Question = Annotated[
    Union[MeaningQuestion, FillBlankQuestion, RelationQuestion],
    Field(discriminator="type"),
]


class QuestionFile(BaseModel):
    schemaVersion: Literal["1.0"] = "1.0"
    datasetVersion: str
    difficulty: Difficulty
    questions: list[Question]


class StageMeta(BaseModel):
    stageId: str = Field(min_length=1, max_length=32)
    order: int = Field(ge=1)
    title: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=120)
    questionCount: int = Field(ge=1)
    allowedTypes: list[QuestionType] = Field(min_length=1)
    bossEnemyId: str = Field(min_length=1, max_length=40)


class DifficultyMeta(BaseModel):
    label: str = Field(min_length=1, max_length=20)
    defaultTimeLimitMs: int = Field(ge=3000, le=30000)
    file: str = Field(min_length=1)
    stages: list[StageMeta] = Field(min_length=1)


class Manifest(BaseModel):
    schemaVersion: Literal["1.0"] = "1.0"
    datasetVersion: str
    generatedAt: str
    licenseNotices: list[str] = Field(min_length=1)
    difficulties: dict[Difficulty, DifficultyMeta]
