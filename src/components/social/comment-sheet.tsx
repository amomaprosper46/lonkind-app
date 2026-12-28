'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Send, BadgeCheck, Languages, Coins, MoreHorizontal, Flag, Mic, Square, Trash2, Reply, X } from 'lucide-react';
import { VerifiedBadge, isVerifiedAccount } from '@/components/ui/verified-badge';
import { db, storage } from '@/lib/firebase';
import { collection, query, orderBy, onSnapshot, Timestamp, doc, getDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import UnifiedReportDialog from './unified-report-dialog';
import { formatDistanceToNow } from 'date-fns';
import type { Post } from './post-card';
import Link from 'next/link';
import { postAuthedJson } from '@/lib/authed-fetch';
import { toast } from '@/hooks/use-toast';
import TipDialog from './tip-dialog';
import { useLiveUserProfile } from '@/hooks/use-live-user-profile';
import { requestLonkindPermission } from '@/lib/lonkind-permissions';
import { VoiceNotePlayer } from './voice-note-player';

export interface CommentReplyRef {
    id: string;
    authorName: string;
    previewText: string;
}

export interface CommentSubmitExtra {
    audioUrl?: string;
    audioDurationSec?: number;
    replyTo?: CommentReplyRef;
}

interface Comment {
    id: string;
    text: string;
    audioUrl?: string;
    audioDurationSec?: number;
    replyTo?: CommentReplyRef;
    author: {
        uid: string;
        name: string;
        handle: string;
        avatarUrl: string;
        isProfessional?: boolean;
    };
    timestamp: Timestamp;
}

interface CurrentUser {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
    email: string;
}

interface CommentSheetProps {
    post: Post | null;
    onOpenChange: (isOpen: boolean) => void;
    onCommentSubmit: (postId: string, commentText: string, extra?: CommentSubmitExtra) => Promise<boolean>;
    currentUser: CurrentUser;
    blockedUids?: Set<string>;
    highlightedCommentId?: string | null;
}

function CommentItemRow({
    comment,
    currentUser,
    isHighlighted,
    translatingCommentId,
    translatedComments,
    showOriginalComment,
    onTranslate,
    getCommentText,
    onReply,
    onTip,
    onReport,
}: {
    comment: Comment;
    currentUser: CurrentUser;
    isHighlighted?: boolean;
    translatingCommentId: string | null;
    translatedComments: Map<string, string>;
    showOriginalComment: Set<string>;
    onTranslate: (comment: Comment) => void;
    getCommentText: (comment: Comment) => string;
    onReply: (comment: Comment, author: Comment['author']) => void;
    onTip: (author: Comment['author']) => void;
    onReport: (comment: Comment, author: Comment['author']) => void;
}) {
    const liveAuthor = useLiveUserProfile(
        comment.author?.uid,
        comment.author?.avatarUrl,
        comment.author?.name,
        comment.author?.handle
    );

    const resolvedAuthor: Comment['author'] = {
        ...comment.author,
        name: liveAuthor.name,
        handle: liveAuthor.handle,
        avatarUrl: liveAuthor.avatarUrl,
        isProfessional: liveAuthor.isProfessional ?? comment.author?.isProfessional,
    };

    return (
        <div
            data-comment-id={comment.id}
            className={
                isHighlighted
                    ? 'flex gap-3 rounded-2xl p-2 -mx-2 bg-indigo-500/15 ring-2 ring-indigo-500 shadow-lg shadow-indigo-500/15 transition-all'
                    : 'flex gap-3 transition-all'
            }
        >
            <Link href={`/profile/${resolvedAuthor.handle}`}>
                <Avatar className="h-9 w-9">
                    <AvatarImage src={resolvedAuthor.avatarUrl} alt={resolvedAuthor.name} data-ai-hint="user avatar" />
                    <AvatarFallback>{resolvedAuthor.name.charAt(0)}</AvatarFallback>
                </Avatar>
            </Link>
            <div className="flex-1">
                <div className={isHighlighted ? 'bg-muted/90 rounded-lg px-4 py-2 border border-indigo-400/50' : 'bg-muted rounded-lg px-4 py-2'}>
                    <div className="flex justify-between items-center">
                        <div className="flex items-center gap-1">
                            <Link href={`/profile/${resolvedAuthor.handle}`} className="font-semibold text-sm hover:underline">
                                {resolvedAuthor.name}
                            </Link>
                            {isVerifiedAccount(resolvedAuthor) && (
                                <VerifiedBadge size="xs" />
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <p className="text-xs text-muted-foreground">
                                {comment.timestamp ? formatDistanceToNow(comment.timestamp.toDate(), { addSuffix: true }) : ''}
                            </p>
                            {resolvedAuthor.uid !== currentUser.uid && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Comment options"
                                            className="h-6 w-6 rounded-full text-muted-foreground hover:text-foreground"
                                        >
                                            <MoreHorizontal className="h-3.5 w-3.5" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="rounded-xl">
                                        <DropdownMenuItem
                                            onClick={() => onReport(comment, resolvedAuthor)}
                                            className="text-destructive cursor-pointer font-semibold"
                                        >
                                            <Flag className="mr-2 h-3.5 w-3.5" />
                                            Report
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>
                    </div>
                    {comment.replyTo && (
                        <div className="mt-1.5 mb-1 rounded-md border-l-2 border-primary bg-background/60 px-2 py-1 text-[11px]">
                            <p className="font-semibold text-primary truncate">Replying to {comment.replyTo.authorName}</p>
                            <p className="text-muted-foreground truncate">{comment.replyTo.previewText}</p>
                        </div>
                    )}
                    {comment.audioUrl ? (
                        <div className="mt-1.5">
                            <VoiceNotePlayer src={comment.audioUrl} durationSec={comment.audioDurationSec} compact />
                            {comment.text && comment.text !== '🎙️ Voice reply' && (
                                <p className="text-sm mt-1 whitespace-pre-wrap">{getCommentText(comment)}</p>
                            )}
                        </div>
                    ) : (
                        <p className="text-sm mt-1 whitespace-pre-wrap">{getCommentText(comment)}</p>
                    )}

                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <Button
                            variant="link"
                            size="sm"
                            className="p-0 h-auto text-xs text-muted-foreground hover:text-primary"
                            onClick={() => onReply(comment, resolvedAuthor)}
                        >
                            <Reply className="mr-1 h-3 w-3" />
                            Reply
                        </Button>
                        {!comment.audioUrl && (translatingCommentId === comment.id ? (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" /> Translating...
                            </div>
                        ) : (
                            <Button variant="link" size="sm" className="p-0 h-auto text-xs" onClick={() => onTranslate(comment)}>
                                <Languages className="mr-1 h-3 w-3" />
                                {translatedComments.has(comment.id)
                                    ? showOriginalComment.has(comment.id)
                                        ? 'Show translation'
                                        : 'Show original'
                                    : 'Translate'}
                            </Button>
                        ))}
                        {resolvedAuthor.uid !== currentUser.uid && (
                            <Button
                                variant="link"
                                size="sm"
                                className="p-0 h-auto text-xs text-muted-foreground hover:text-primary"
                                onClick={() => onTip(resolvedAuthor)}
                            >
                                <Coins className="mr-1 h-3 w-3" />
                                Tip
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function CommentSheet({ post, onOpenChange, onCommentSubmit, currentUser, blockedUids, highlightedCommentId }: CommentSheetProps) {
    const [comments, setComments] = useState<Comment[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [activeHighlightId, setActiveHighlightId] = useState<string | null>(highlightedCommentId || null);
    const [newComment, setNewComment] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const [translatedComments, setTranslatedComments] = useState<Map<string, string>>(new Map());
    const [translatingCommentId, setTranslatingCommentId] = useState<string | null>(null);
    const [showOriginalComment, setShowOriginalComment] = useState<Set<string>>(new Set());
    const [tipRecipient, setTipRecipient] = useState<Comment['author'] | null>(null);
    const [replyingTo, setReplyingTo] = useState<CommentReplyRef | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [recordingSec, setRecordingSec] = useState(0);
    const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
    const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const [reportCommentTarget, setReportCommentTarget] = useState<{
        comment: Comment;
        author: Comment['author'];
    } | null>(null);

    const discardAudio = () => {
        if (audioPreviewUrl) {
            try { URL.revokeObjectURL(audioPreviewUrl); } catch {}
        }
        setAudioPreviewUrl(null);
        setAudioBlob(null);
        setRecordingSec(0);
    };

    const startVoiceRecording = async () => {
        if (isRecording || isSubmitting) return;
        const perm = await requestLonkindPermission('microphone', {
            contextLabel: 'Voice Reply',
        });
        if (!perm.allowed) return;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                ? 'audio/webm;codecs=opus'
                : 'audio/webm';
            const recorder = new MediaRecorder(stream, { mimeType });
            mediaRecorderRef.current = recorder;
            const chunks: Blob[] = [];
            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) chunks.push(ev.data);
            };
            recorder.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                if (recordTimerRef.current) clearInterval(recordTimerRef.current);
                if (chunks.length > 0) {
                    const blob = new Blob(chunks, { type: mimeType });
                    setAudioBlob(blob);
                    setAudioPreviewUrl(URL.createObjectURL(blob));
                }
                setIsRecording(false);
            };
            recorder.start();
            setRecordingSec(0);
            setIsRecording(true);
            recordTimerRef.current = setInterval(() => {
                setRecordingSec((s) => {
                    if (s >= 59) {
                        recorder.stop();
                        return 60;
                    }
                    return s + 1;
                });
            }, 1000);
        } catch {
            toast({
                variant: 'destructive',
                title: 'Microphone Unavailable',
                description: 'Could not start voice recording.',
            });
        }
    };

    const stopVoiceRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
    };

    useEffect(() => {
        return () => {
            if (recordTimerRef.current) clearInterval(recordTimerRef.current);
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                try { mediaRecorderRef.current.stop(); } catch {}
            }
        };
    }, []);

    useEffect(() => {
        if (post) {
            setIsLoading(true);
            const commentsRef = collection(db, 'posts', post.id, 'comments');
            const q = query(commentsRef, orderBy('timestamp', 'asc'));

            const unsubscribe = onSnapshot(q, (snapshot) => {
                const commentsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Comment));
                setComments(commentsList);
                setIsLoading(false);
                // Clear translations when post changes
                setTranslatedComments(new Map());
                setShowOriginalComment(new Set());
                setTranslatingCommentId(null);
            });

            return () => unsubscribe();
        }
    }, [post]);

    useEffect(() => {
        setActiveHighlightId(highlightedCommentId || null);
    }, [highlightedCommentId, post?.id]);

    useEffect(() => {
        if (!post || isLoading || !highlightedCommentId) return;
        const hasMatch = comments.some((c) => c.id === highlightedCommentId);
        if (!hasMatch) return;

        const scrollTimer = setTimeout(() => {
            const el = document.querySelector(`[data-comment-id="${CSS.escape(highlightedCommentId)}"]`);
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 120);

        const clearTimer = setTimeout(() => {
            setActiveHighlightId((prev) => (prev === highlightedCommentId ? null : prev));
        }, 5500);

        return () => {
            clearTimeout(scrollTimer);
            clearTimeout(clearTimer);
        };
    }, [post, isLoading, highlightedCommentId, comments]);
    
    const isPostAuthorBlocked = async (postAuthorUid?: string): Promise<boolean> => {
        if (!postAuthorUid || !currentUser?.uid || postAuthorUid === currentUser.uid) return false;
        const [blockedByAuthor, blockedAuthor] = await Promise.all([
            getDoc(doc(db, 'blocks', `${postAuthorUid}_${currentUser.uid}`)).catch(() => null),
            getDoc(doc(db, 'blocks', `${currentUser.uid}_${postAuthorUid}`)).catch(() => null),
        ]);
        if (blockedByAuthor?.exists() || blockedAuthor?.exists() || blockedUids?.has(postAuthorUid)) {
            toast({
                variant: 'destructive',
                title: 'Action Unavailable',
                description: 'You cannot comment on posts from a blocked user.',
            });
            return true;
        }
        return false;
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if ((!newComment.trim() && !audioBlob) || !post) return;
        
        setIsSubmitting(true);
        try {
            if (await isPostAuthorBlocked(post.author?.uid)) {
                return;
            }
            let audioUrl: string | undefined;
            if (audioBlob) {
                const storageRef = ref(storage, `comment_audio/${post.id}/${currentUser.uid}/${Date.now()}.webm`);
                const snap = await uploadBytes(storageRef, audioBlob, {
                    contentType: audioBlob.type || 'audio/webm',
                });
                audioUrl = await getDownloadURL(snap.ref);
            }
            const commentText = newComment.trim() || '🎙️ Voice reply';
            const success = await onCommentSubmit(post.id, commentText, {
                ...(audioUrl ? { audioUrl, audioDurationSec: recordingSec } : {}),
                ...(replyingTo ? { replyTo: replyingTo } : {}),
            });
            if (success) {
                setNewComment('');
                setReplyingTo(null);
                discardAudio();
            }
        } catch (err) {
            console.error('Comment submit failed:', err);
            toast({
                variant: 'destructive',
                title: 'Comment Failed',
                description: 'Could not send your reply right now.',
            });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTranslateComment = async (comment: Comment) => {
        const { id, text } = comment;
        if (translatedComments.has(id)) {
            setShowOriginalComment(prev => {
                const newSet = new Set(prev);
                if (newSet.has(id)) {
                    newSet.delete(id);
                } else {
                    newSet.add(id);
                }
                return newSet;
            });
            return;
        }

        setTranslatingCommentId(id);
        try {
            const res = await postAuthedJson<{ success?: boolean; translation?: string }>('/api/ai/tools', {
                action: 'translate_text',
                text,
            });
            const translation = res.data?.translation;
            if (!res.ok || !translation) {
                throw new Error('Could not translate the comment.');
            }
            setTranslatedComments(prev => new Map(prev).set(id, translation));
            setShowOriginalComment(prev => {
                const newSet = new Set(prev);
                newSet.delete(id);
                return newSet;
            });
        } catch (error) {
            console.error("Translation error:", error);
            toast({ variant: 'destructive', title: 'Translation Failed', description: 'Could not translate the comment.' });
        } finally {
            setTranslatingCommentId(null);
        }
    };

    const getCommentText = (comment: Comment) => {
        if (showOriginalComment.has(comment.id) || !translatedComments.has(comment.id)) {
            return comment.text;
        }
        return translatedComments.get(comment.id) || comment.text;
    }


    return (
        <Sheet open={!!post} onOpenChange={onOpenChange}>
            <SheetContent className="flex flex-col p-0" side="right">
                {post ? (
                    <>
                        {tipRecipient && (
                            <TipDialog 
                                isOpen={!!tipRecipient} 
                                onOpenChange={(open) => !open && setTipRecipient(null)} 
                                currentUser={currentUser} 
                                recipient={tipRecipient} 
                            />
                        )}
                        {reportCommentTarget && (
                            <UnifiedReportDialog
                                isOpen={!!reportCommentTarget}
                                onClose={() => setReportCommentTarget(null)}
                                reporterUid={currentUser.uid}
                                reporterName={currentUser.name || 'Community Member'}
                                reporterHandle={currentUser.handle || 'anonymous'}
                                targetType="comment"
                                targetId={reportCommentTarget.comment.id}
                                targetOwnerUid={reportCommentTarget.author.uid || 'unknown'}
                                targetAuthorHandle={reportCommentTarget.author.handle}
                                targetContentSnippet={reportCommentTarget.comment.text}
                            />
                        )}
                        <SheetHeader className="p-6 pb-4 border-b">
                            <SheetTitle>Comments on {post.author.name}'s post</SheetTitle>
                            <SheetDescription>
                                Join the conversation.
                            </SheetDescription>
                        </SheetHeader>

                        <ScrollArea className="flex-1">
                            <div className="p-6 space-y-6">
                                {isLoading ? (
                                    <div className="flex justify-center items-center py-8">
                                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                    </div>
                                ) : comments.filter((c) => !blockedUids?.has(c.author?.uid)).length > 0 ? (
                                    comments
                                        .filter((c) => !blockedUids?.has(c.author?.uid))
                                        .map(comment => (
                                        <CommentItemRow
                                            key={comment.id}
                                            comment={comment}
                                            currentUser={currentUser}
                                            isHighlighted={activeHighlightId === comment.id}
                                            translatingCommentId={translatingCommentId}
                                            translatedComments={translatedComments}
                                            showOriginalComment={showOriginalComment}
                                            onTranslate={handleTranslateComment}
                                            getCommentText={getCommentText}
                                            onReply={(c, author) =>
                                                setReplyingTo({
                                                    id: c.id,
                                                    authorName: author.name,
                                                    previewText: c.audioUrl ? '🎙️ Voice reply' : c.text.slice(0, 90),
                                                })
                                            }
                                            onTip={(author) => setTipRecipient(author)}
                                            onReport={(c, author) => setReportCommentTarget({ comment: c, author })}
                                        />
                                    ))
                                ) : (
                                    <div className="text-center text-muted-foreground py-16">
                                        <p className="font-semibold">No comments yet</p>
                                        <p className="text-sm">Be the first to comment or drop a voice reply.</p>
                                    </div>
                                )}
                            </div>
                        </ScrollArea>

                        <div className="p-4 bg-background border-t space-y-2.5">
                            {replyingTo && (
                                <div className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-primary bg-muted/60 px-3 py-1.5 text-xs">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-bold text-primary truncate">Replying to {replyingTo.authorName}</p>
                                        <p className="text-muted-foreground truncate">{replyingTo.previewText}</p>
                                    </div>
                                    <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0" onClick={() => setReplyingTo(null)}>
                                        <X className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            )}
                            {isRecording ? (
                                <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs">
                                    <span className="font-bold text-rose-500 animate-pulse">
                                        Recording voice reply ({recordingSec}s)
                                    </span>
                                    <Button type="button" size="sm" variant="destructive" onClick={stopVoiceRecording} className="h-7 rounded-lg gap-1">
                                        <Square className="h-3 w-3" /> Stop
                                    </Button>
                                </div>
                            ) : audioPreviewUrl ? (
                                <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1.5">
                                    <div className="flex-1 min-w-0">
                                        <VoiceNotePlayer src={audioPreviewUrl} durationSec={recordingSec} compact />
                                    </div>
                                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={discardAudio} title="Discard voice reply">
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            ) : null}
                             <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
                                <Avatar className="h-9 w-9 shrink-0">
                                    <AvatarImage src={currentUser.avatarUrl} alt={currentUser.name} data-ai-hint="user avatar" />
                                    <AvatarFallback>{currentUser.name.charAt(0)}</AvatarFallback>
                                </Avatar>
                                <Input 
                                    placeholder={audioBlob ? 'Add caption (optional)...' : 'Write a comment or voice reply...'}
                                    value={newComment}
                                    onChange={(e) => setNewComment(e.target.value)}
                                    disabled={isSubmitting || isRecording}
                                    className="flex-1"
                                />
                                <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    onClick={isRecording ? stopVoiceRecording : startVoiceRecording}
                                    disabled={isSubmitting}
                                    title={isRecording ? 'Stop voice reply' : 'Record voice reply'}
                                    className="shrink-0"
                                >
                                    {isRecording ? <Square className="h-4 w-4 text-rose-500" /> : <Mic className="h-4 w-4" />}
                                </Button>
                                <Button type="submit" size="icon" disabled={isSubmitting || isRecording || (!newComment.trim() && !audioBlob)} className="shrink-0">
                                    {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5"/>}
                                </Button>
                            </form>
                        </div>
                    </>
                ) : (
                    <div className="flex items-center justify-center h-full">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
