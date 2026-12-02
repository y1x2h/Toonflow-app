/// <reference path="./types.d.ts" />

import deepSeek from "./src/language/deepSeek";
import openAi from "./src/language/openAi";
import glm from "./src/language/glm";
import anthropic from "./src/language/anthropic";
import moonshot from "./src/language/moonshot";
import qwen from "./src/language/qwen";
import xAi from "./src/language/xAi";
import apiMart from "./src/media/apiMart";
import metaso from "./src/media/metaso";
import compshare from "./src/media/compshare";

export type Provider = ProviderDefinition;
export type ProviderPrice = NonNullable<Awaited<ReturnType<NonNullable<Provider["getPrice"]>>>>;
export type ProviderPriceRequest = Parameters<NonNullable<Provider["getPrice"]>>[0];
export type ProviderPriceReference = NonNullable<ProviderPriceRequest["images"]>[number];
export type ProviderBalance = Awaited<ReturnType<NonNullable<Provider["getBalance"]>>>;
export type ProviderTools = ProviderContext["tool"];
export type ProviderTaskData = Parameters<NonNullable<ProviderContext["saveTaskData"]>>[0];
export type AudioConvertOptions = Parameters<ProviderTools["audio"]["convert"]>[1];
export type { FfmpegFactory, FfmpegCommand } from "@toonflow/ffmpeg/types";

export const languageProviders = [deepSeek, openAi, glm, anthropic, moonshot, qwen, xAi] as const;
export const mediaProviders = [apiMart, metaso, compshare] as const;
