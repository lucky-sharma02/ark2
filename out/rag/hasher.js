"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeFileHash = computeFileHash;
exports.loadHashStore = loadHashStore;
exports.saveHashStore = saveHashStore;
exports.getChangedFiles = getChangedFiles;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const HASH_FILE_NAME = 'hashes.json';
function computeFileHash(filePath) {
    const content = fs.readFileSync(filePath, 'utf-8');
    return crypto.createHash('sha256').update(content).digest('hex');
}
function loadHashStore(cacheDir) {
    const hashFile = path.join(cacheDir, HASH_FILE_NAME);
    if (!fs.existsSync(hashFile))
        return {};
    try {
        return JSON.parse(fs.readFileSync(hashFile, 'utf-8'));
    }
    catch {
        return {};
    }
}
function saveHashStore(cacheDir, store) {
    const hashFile = path.join(cacheDir, HASH_FILE_NAME);
    fs.writeFileSync(hashFile, JSON.stringify(store, null, 2), 'utf-8');
}
function getChangedFiles(filePaths, hashStore) {
    return filePaths.filter(fp => {
        try {
            const current = computeFileHash(fp);
            return current !== hashStore[fp];
        }
        catch {
            return false;
        }
    });
}
//# sourceMappingURL=hasher.js.map