using System;
using System.Collections.Generic;
using System.IO;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class SandboxPath
    {
        // Lexical containment is case-sensitive (like Node/Python): "../SANDBOX/x" escapes "sandbox"
        // even where the filesystem is case-insensitive, and is a different directory where it is not.
        internal static string GetRelativePathCompat(string root, string full)
        {
            var r = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var f = full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (string.Equals(full.TrimEnd(Path.DirectorySeparatorChar), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.Ordinal))
                return ".";
            if (f.StartsWith(r, StringComparison.Ordinal))
                return f.Substring(r.Length).Replace('\\', '/');
            return "..";
        }

        // Symlinks/reparse points met while walking a directory are skipped (not listed, followed or read),
        // like Node/Python, so recursion can never leave fsRoot. Fails closed if attributes can't be read.
        internal static bool IsLinkEntry(string path)
        {
            try { return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0; }
            catch (IOException) { return true; }
            catch (UnauthorizedAccessException) { return true; }
        }

#if NET8_0_OR_GREATER
        // Ordinal on every platform (like Node/Python): a case-insensitive compare lets a sibling dir escape on case-sensitive volumes.
        private const StringComparison PathComparison = StringComparison.Ordinal;

        private static string RealPath(string path)
        {
            var seps = new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar };
            var full = Path.GetFullPath(path);
            var current = Path.GetPathRoot(full) ?? "";
            var pending = new List<string>(full.Substring(current.Length).Split(seps, StringSplitOptions.RemoveEmptyEntries));
            var hops = 0;
            while (pending.Count > 0)
            {
                var part = pending[0];
                pending.RemoveAt(0);
                if (part == ".") continue;
                // ".." applies to the already-resolved path, never textually to a link target.
                if (part == "..") { current = Path.GetDirectoryName(current) ?? current; continue; }
                var next = Path.Combine(current, part);
                FileSystemInfo fsi = Directory.Exists(next) ? new DirectoryInfo(next) : new FileInfo(next);
                string? target;
                try { target = fsi.LinkTarget; }
                catch (FileNotFoundException) { target = null; }
                catch (DirectoryNotFoundException) { target = null; }
                catch (Exception) { throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Unable to resolve symlink inside fsRoot."); }
                if (target == null) { current = next; continue; }
                // Existing link whose target cannot be resolved (dangling): deny, same as Node/Python.
                var linkDir = Path.GetDirectoryName(next) ?? current;
                var linkDest = Path.GetFullPath(Path.Combine(linkDir, target));
                if (!File.Exists(linkDest) && !Directory.Exists(linkDest))
                    throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Dangling symlink inside fsRoot.");
                if (++hops > 40) throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Too many symlink hops.");
                var targetRoot = Path.IsPathRooted(target) ? Path.GetPathRoot(target) ?? "" : "";
                if (targetRoot.Length > 0) current = targetRoot;
                pending.InsertRange(0, target.Substring(targetRoot.Length).Split(seps, StringSplitOptions.RemoveEmptyEntries));
            }
            return current;
        }
#endif

        internal static (string root, string target, string rel) ResolveSandboxPath(string fsRoot, string relativePath)
        {
            var relInp = string.IsNullOrEmpty(relativePath) ? "." : relativePath;
            if (relInp.IndexOf('\0') >= 0)
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Null bytes are not permitted in sandbox paths.");
            if (Path.IsPathRooted(relInp))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Absolute paths are not permitted inside sandbox.");

            var root = Path.GetFullPath(string.IsNullOrEmpty(fsRoot) ? "./workspace" : fsRoot);
            Directory.CreateDirectory(root);
            var candidate = Path.GetFullPath(Path.Combine(root, relInp));
            var rel = GetRelativePathCompat(root, candidate);
            if (rel.StartsWith("..", StringComparison.Ordinal) || Path.IsPathRooted(rel))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Requested path escapes configured fsRoot.");

#if NET8_0_OR_GREATER
            var realRoot = RealPath(root);
            var probe = candidate;
            // Dangling symlinks report !Exists but must still be resolved, so stop on them too.
            static bool IsLink(string p) { try { return new FileInfo(p).LinkTarget != null; } catch (FileNotFoundException) { return false; } catch (DirectoryNotFoundException) { return false; } }
            while (!File.Exists(probe) && !Directory.Exists(probe) && !IsLink(probe))
            {
                var parent = Path.GetDirectoryName(probe);
                if (string.IsNullOrEmpty(parent) || parent == probe) break;
                probe = parent;
            }
            var realProbe = RealPath(probe);
            var rootSep = realRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var probeNorm = realProbe.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (!string.Equals(probeNorm, rootSep.TrimEnd(Path.DirectorySeparatorChar), PathComparison)
                && !(probeNorm + Path.DirectorySeparatorChar).StartsWith(rootSep, PathComparison))
                throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Path resolves outside configured fsRoot via symlink.");
#else
            // No LinkTarget API: fail closed on any existing reparse point below root.
            var cur = candidate;
            var rootTrim = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            while (cur.Length > rootTrim.Length && !string.Equals(cur.TrimEnd(Path.DirectorySeparatorChar), rootTrim, StringComparison.Ordinal))
            {
                // GetAttributes does not follow the final link, so dangling symlinks are caught too.
                FileAttributes? attrs = null;
                try { attrs = File.GetAttributes(cur); }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
                catch (IOException) { throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Unable to resolve symlink inside fsRoot."); }
                if (attrs.HasValue && (attrs.Value & FileAttributes.ReparsePoint) != 0)
                    throw new ToolExecutionException("SANDBOX_PATH_DENIED", "Symlink or reparse point inside fsRoot is not permitted.");
                var up = Path.GetDirectoryName(cur);
                if (string.IsNullOrEmpty(up) || up == cur) break;
                cur = up;
            }
#endif
            return (root, candidate, rel);
        }
    }
}
