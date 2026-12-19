import React, {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import {
    View,
    Text,
    TextInput,
    FlatList,
    TouchableOpacity,
    Pressable,
    Image,
    Alert,
    ActivityIndicator,
    KeyboardAvoidingView,
    Keyboard,
    Modal,
    Animated,
    Dimensions,
    Platform,
    StyleSheet,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import { askAssistant } from '../services/assistantService';
import {
    applyRoutineAction,
    saveGroups,
    saveRoutines,
    saveSkinProfile,
} from '../services/storageService';
import { syncAllNotifications } from '../services/notificationService';
import { stepDaysText } from '../utils/routineUtils';

const STORAGE_KEY = '@skincycle_chat_sessions';
const DEFAULT_IMAGE_PROMPT = 'Bu fotoğrafı cilt bakımı açısından inceler misin?';
const DRAWER_WIDTH = Dimensions.get('window').width;

const QUICK_QUESTIONS = [
    '✨ Bana cildime uygun sade bir akşam rutini oluştur',
    '✨ Mevcut rutinimi incele, çakışma veya eksik var mı?',
    'BHA ve Retinol aynı gece kullanılır mı?',
    'Cilt bariyerim hassaslaştı, ne yapmalıyım?',
];

function ActionCard({ message, onApply, applying }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
    const { action, actionApplied } = message;
    if (!action) return null;

    return (
        <View style={styles.actionCard}>
            <View style={styles.actionHeader}>
                <Ionicons name="sparkles" size={16} color={COLORS.primary} />
                <Text style={styles.actionSummary}>{action.summary}</Text>
            </View>

            <View style={styles.actionSteps}>
                {(action.steps || []).map((step, idx) => (
                    <View key={`${step.name}-${idx}`} style={styles.actionStepRow}>
                        <Text style={styles.actionStepBullet}>•</Text>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.actionStepName}>
                                {step.name}{' '}
                                {step.linkedId ? (
                                    <Text style={styles.actionStepLinked}>[Bağlı] </Text>
                                ) : null}
                                <Text style={styles.actionStepDays}>({stepDaysText(step)})</Text>
                            </Text>
                            {!!step.note && (
                                <Text style={styles.actionStepNote} numberOfLines={2}>
                                    {step.note}
                                </Text>
                            )}
                        </View>
                    </View>
                ))}
            </View>

            <TouchableOpacity
                style={[styles.applyBtn, actionApplied && styles.applyBtnDone]}
                onPress={() => onApply(message)}
                disabled={actionApplied || applying}
            >
                {applying ? (
                    <ActivityIndicator size="small" color={COLORS.primaryText} />
                ) : (
                    <Text style={[styles.applyBtnText, actionApplied && styles.applyBtnDoneText]}>
                        {actionApplied ? '✓ Rutinlerine Uygulandı' : '✓ Rutinlerime Uygula'}
                    </Text>
                )}
            </TouchableOpacity>
        </View>
    );
}

function ProfileActionCard({ message, onApply, applying }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
    const { profileAction, profileActionApplied } = message;
    if (!profileAction) return null;

    return (
        <View style={styles.actionCard}>
            <View style={styles.actionHeader}>
                <Ionicons name="person-circle-outline" size={18} color={COLORS.primary} />
                <Text style={styles.actionSummary}>{profileAction.summary}</Text>
            </View>

            <View style={styles.profilePreview}>
                {!!profileAction.skinType && (
                    <View style={styles.profileRow}>
                        <Text style={styles.profileLabel}>Cilt Tipi:</Text>
                        <View style={styles.profileBadge}>
                            <Text style={styles.profileBadgeText}>{profileAction.skinType}</Text>
                        </View>
                    </View>
                )}

                {profileAction.concerns?.length > 0 && (
                    <View style={styles.profileConcernsWrap}>
                        {profileAction.concerns.map((c) => (
                            <View key={c} style={styles.profileConcernChip}>
                                <Text style={styles.profileConcernText}>{c}</Text>
                            </View>
                        ))}
                    </View>
                )}

                {!!profileAction.notes && (
                    <Text style={styles.actionStepNote}>📝 {profileAction.notes}</Text>
                )}
            </View>

            <TouchableOpacity
                style={[styles.applyBtn, profileActionApplied && styles.applyBtnDone]}
                onPress={() => onApply(message)}
                disabled={profileActionApplied || applying}
            >
                {applying ? (
                    <ActivityIndicator size="small" color={COLORS.primaryText} />
                ) : (
                    <Text
                        style={[
                            styles.applyBtnText,
                            profileActionApplied && styles.applyBtnDoneText,
                        ]}
                    >
                        {profileActionApplied
                            ? '✓ Cilt Profiline Uygulandı'
                            : '✓ Cilt Profilime Uygula'}
                    </Text>
                )}
            </TouchableOpacity>
        </View>
    );
}

function Bubble({
    message,
    isEditing,
    editingText,
    onChangeEditingText,
    onCancelEdit,
    onSaveEdit,
    onLongPressMessage,
    onPressImage,
    onApplyAction,
    onApplyProfileAction,
    applyingId,
}) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
    const isUser = message.role === 'user';

    if (isUser && isEditing) {
        const canSave = !!editingText.trim();
        return (
            <View style={styles.messageGroup}>
                <View style={[styles.row, styles.rowUser]}>
                    <View style={styles.inlineEditCard}>
                        <TextInput
                            style={styles.inlineEditInput}
                            value={editingText}
                            onChangeText={onChangeEditingText}
                            multiline
                            autoFocus
                            maxLength={500}
                            placeholder="Mesajını düzenle..."
                            placeholderTextColor={COLORS.textSecondary}
                        />
                        <View style={styles.inlineEditActions}>
                            <TouchableOpacity
                                style={styles.inlineCancelBtn}
                                onPress={onCancelEdit}
                            >
                                <Text style={styles.inlineCancelText}>İptal</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.inlineSaveBtn,
                                    !canSave && styles.inlineSaveBtnOff,
                                ]}
                                onPress={onSaveEdit}
                                disabled={!canSave}
                            >
                                <Text style={styles.inlineSaveText}>Güncelle</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View style={styles.messageGroup}>
            <View style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}>
                {isUser ? (
                    <TouchableOpacity
                        activeOpacity={0.85}
                        delayLongPress={260}
                        onLongPress={() => onLongPressMessage(message)}
                        style={[styles.bubble, styles.bubbleUser]}
                    >
                        {!!message.imageUri && (
                            <TouchableOpacity
                                activeOpacity={0.85}
                                delayLongPress={260}
                                onPress={() => onPressImage?.(message.imageUri)}
                                onLongPress={() => onLongPressMessage(message)}
                                accessibilityRole="imagebutton"
                                accessibilityLabel="Fotoğrafı tam ekran görüntüle"
                            >
                                <Image
                                    source={{ uri: message.imageUri }}
                                    style={styles.bubbleImage}
                                    resizeMode="cover"
                                />
                            </TouchableOpacity>
                        )}
                        <Text style={[styles.bubbleText, styles.bubbleTextUser]}>
                            {message.text}
                        </Text>
                    </TouchableOpacity>
                ) : message.isError ? (
                    <TouchableOpacity
                        activeOpacity={0.85}
                        delayLongPress={260}
                        onLongPress={() => onLongPressMessage(message)}
                        style={styles.bubbleError}
                    >
                        <Text style={[styles.bubbleText, styles.bubbleTextError]}>
                            {message.text}
                        </Text>
                    </TouchableOpacity>
                ) : (
                    <TouchableOpacity
                        activeOpacity={0.85}
                        delayLongPress={260}
                        onLongPress={() => onLongPressMessage(message)}
                        style={styles.bubbleAssistant}
                    >
                        <View style={styles.botIconBadge}>
                            <Ionicons name="sparkles" size={13} color={COLORS.primary} />
                        </View>
                        <View style={styles.botTextWrap}>
                            <Text style={styles.bubbleTextAssistant}>{message.text}</Text>
                        </View>
                    </TouchableOpacity>
                )}
            </View>
            {!isUser && !!message.action && (
                <ActionCard
                    message={message}
                    onApply={onApplyAction}
                    applying={applyingId === message.id}
                />
            )}
            {!isUser && !!message.profileAction && (
                <ProfileActionCard
                    message={message}
                    onApply={onApplyProfileAction}
                    applying={applyingId === `profile:${message.id}`}
                />
            )}
        </View>
    );
}

export default function AssistantScreen({ navigation, route }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
    const insets = useSafeAreaInsets();
    const [sessions, setSessions] = useState([]);
    const [activeId, setActiveId] = useState(null);
    const [input, setInput] = useState('');
    const [pendingImage, setPendingImage] = useState(null); // { uri, base64, mimeType }
    const [previewImageUri, setPreviewImageUri] = useState(null);
    const [previewError, setPreviewError] = useState(false);
    const [editingMsgId, setEditingMsgId] = useState(null);
    const [editingText, setEditingText] = useState('');
    const [menuMessage, setMenuMessage] = useState(null);
    const [copiedToast, setCopiedToast] = useState(false);
    const [loadingId, setLoadingId] = useState(null);
    const [applyingId, setApplyingId] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [keyboardPad, setKeyboardPad] = useState(0);
    const [drawerVisible, setDrawerVisible] = useState(false);
    const listRef = useRef(null);
    const inputRef = useRef(null);
    const abortControllerRef = useRef(null);
    const toastTimerRef = useRef(null);
    const slide = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
    const touchRef = useRef({ startX: 0, startY: 0, lastDx: 0, swiping: false });

    const activeSession = sessions.find((s) => s.id === activeId);
    const messages = activeSession?.messages ?? [];
    const loading = loadingId !== null && loadingId === (activeId ?? 'draft');

    useEffect(
        () => () => {
            abortControllerRef.current?.abort();
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        },
        []
    );

    /* ----------------------------- Kalıcılık ----------------------------- */
    useEffect(() => {
        (async () => {
            try {
                const json = await AsyncStorage.getItem(STORAGE_KEY);
                if (json) {
                    const list = JSON.parse(json);
                    if (Array.isArray(list)) {
                        const nonEmpty = list.filter(
                            (s) => Array.isArray(s?.messages) && s.messages.length > 0
                        );
                        setSessions(nonEmpty);
                    }
                }
            } catch (e) {
                console.warn('Sohbet geçmişi okunamadı:', e);
            } finally {
                setLoaded(true);
            }
        })();
    }, []);

    useEffect(() => {
        if (!loaded) return;
        // Depolamayı şişirmemek için yalnızca mesaj metni ve yerel imageUri saklanır (base64 asla kaydedilmez)
        const sanitized = sessions
            .filter((s) => Array.isArray(s?.messages) && s.messages.length > 0)
            .map((s) => ({
                ...s,
                messages: s.messages.map(({ imageBase64, base64, ...rest }) => rest),
            }));
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized)).catch((e) =>
            console.warn('Sohbet geçmişi kaydedilemedi:', e)
        );
    }, [sessions, loaded]);

    /* ------------------------------ Klavye ------------------------------ */
    const scrollToEnd = useCallback((animated = true) => {
        setTimeout(() => listRef.current?.scrollToEnd({ animated }), 100);
    }, []);

    useEffect(() => {
        const showEvt = Platform.OS === 'android' ? 'keyboardDidShow' : 'keyboardWillShow';
        const showSub = Keyboard.addListener(showEvt, (e) => {
            if (Platform.OS === 'android') {
                setKeyboardPad(Math.max(0, e.endCoordinates.height - 60));
            }
            if (!editingMsgId) scrollToEnd();
        });
        const hideSub = Keyboard.addListener('keyboardDidHide', () => {
            if (Platform.OS === 'android') setKeyboardPad(0);
        });
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, [scrollToEnd, editingMsgId]);

    /* ------------------------------ Çekmece ------------------------------ */
    const openDrawer = useCallback(() => {
        Keyboard.dismiss();
        slide.setValue(-DRAWER_WIDTH);
        setDrawerVisible(true);
        requestAnimationFrame(() => {
            Animated.timing(slide, {
                toValue: 0,
                duration: 240,
                useNativeDriver: true,
            }).start();
        });
    }, [slide]);

    const closeDrawer = useCallback(() => {
        Animated.timing(slide, {
            toValue: -DRAWER_WIDTH,
            duration: 200,
            useNativeDriver: true,
        }).start(() => {
            setDrawerVisible(false);
        });
    }, [slide]);

    const handleTouchStart = (e) => {
        touchRef.current = {
            startX: e.nativeEvent.pageX,
            startY: e.nativeEvent.pageY,
            lastDx: 0,
            swiping: false,
        };
    };

    const handleTouchMove = (e) => {
        const dx = e.nativeEvent.pageX - touchRef.current.startX;
        const dy = e.nativeEvent.pageY - touchRef.current.startY;

        if (!touchRef.current.swiping && dx < -15 && Math.abs(dx) > Math.abs(dy)) {
            touchRef.current.swiping = true;
        }

        if (touchRef.current.swiping) {
            touchRef.current.lastDx = dx;
            slide.setValue(Math.min(0, Math.max(-DRAWER_WIDTH, dx)));
        }
    };

    const handleTouchEnd = () => {
        if (!touchRef.current.swiping) return;
        const finalDx = touchRef.current.lastDx;
        touchRef.current.swiping = false;

        if (finalDx < -60) {
            closeDrawer();
        } else {
            Animated.spring(slide, {
                toValue: 0,
                useNativeDriver: true,
            }).start();
        }
    };

    const stopGeneration = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        setLoadingId(null);
    }, []);

    const startNewChat = useCallback(() => {
        stopGeneration();
        setActiveId(null);
        setEditingMsgId(null);
        setEditingText('');
        setInput('');
        setPendingImage(null);
    }, [stopGeneration]);

    useEffect(() => {
        const unsubTab = navigation?.addListener('tabPress', () => {
            if (navigation.isFocused()) {
                Keyboard.dismiss();
                setMenuMessage(null);
                setPreviewImageUri(null);
                setPreviewError(false);
                setDrawerVisible(false);
                slide.setValue(-DRAWER_WIDTH);
                startNewChat();
            }
        });
        return () => unsubTab?.();
    }, [navigation, slide, startNewChat]);

    const selectSession = (id) => {
        setActiveId(id);
        setEditingMsgId(null);
        setEditingText('');
        setPendingImage(null);
        closeDrawer();
        scrollToEnd(false);
    };

    const deleteSession = (id) => {
        Alert.alert('Sohbeti Sil', 'Bu sohbeti silmek istediğinize emin misiniz?', [
            { text: 'İptal', style: 'cancel' },
            {
                text: 'Sil',
                style: 'destructive',
                onPress: () => {
                    setSessions((prev) => prev.filter((s) => s.id !== id));
                    if (id === activeId) {
                        setActiveId(null);
                        setEditingMsgId(null);
                        setEditingText('');
                    }
                },
            },
        ]);
    };

    /* ------------------------ Uzun basma menüsü ------------------------ */
    const openImagePreview = useCallback((uri) => {
        if (!uri) return;
        Keyboard.dismiss();
        setPreviewError(false);
        setPreviewImageUri(uri);
    }, []);

    const closeImagePreview = useCallback(() => {
        setPreviewImageUri(null);
        setPreviewError(false);
    }, []);

    const openMessageMenu = useCallback((message) => {
        if (!message) return;
        Keyboard.dismiss();
        setMenuMessage(message);
    }, []);

    const handleCopyMessage = async () => {
        if (!menuMessage?.text) {
            setMenuMessage(null);
            return;
        }
        try {
            await Clipboard.setStringAsync(menuMessage.text);
            setCopiedToast(true);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setCopiedToast(false), 1800);
        } catch (e) {
            Alert.alert('Hata', 'Metin kopyalanamadı.');
        } finally {
            setMenuMessage(null);
        }
    };

    const handleStartInlineEdit = () => {
        if (!menuMessage || menuMessage.role !== 'user') {
            setMenuMessage(null);
            return;
        }
        const target = menuMessage;
        setMenuMessage(null);
        stopGeneration();
        setEditingMsgId(target.id);
        setEditingText(target.text);
    };

    const cancelInlineEdit = useCallback(() => {
        setEditingMsgId(null);
        setEditingText('');
    }, []);

    const handleQuickQuestion = (q) => {
        setInput(q);
        setTimeout(() => inputRef.current?.focus(), 40);
    };

    /* ------------------------------ Başlık ------------------------------ */
    useLayoutEffect(() => {
        navigation?.setOptions({
            headerLeft: () => (
                <TouchableOpacity onPress={openDrawer} style={styles.headerBtn} hitSlop={8}>
                    <Ionicons name="menu-outline" size={26} color={COLORS.text} />
                </TouchableOpacity>
            ),
            headerRight: () => (
                <TouchableOpacity onPress={startNewChat} style={styles.headerBtn} hitSlop={8}>
                    <Ionicons name="create-outline" size={24} color={COLORS.primary} />
                </TouchableOpacity>
            ),
        });
    }, [navigation, openDrawer, startNewChat, styles, COLORS]);

    /* ------------------------------ Fotoğraf seçimi ------------------------------ */
    const pickFromCamera = async () => {
        try {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) {
                Alert.alert('İzin Gerekli', 'Kamerayı kullanabilmek için izin vermelisin.');
                return;
            }
            const res = await ImagePicker.launchCameraAsync({
                mediaTypes: ['images'],
                base64: true,
                quality: 0.6,
            });
            if (!res.canceled && res.assets?.length) {
                const a = res.assets[0];
                if (a?.base64) {
                    setPendingImage({
                        uri: a.uri,
                        base64: a.base64,
                        mimeType: a.mimeType || 'image/jpeg',
                    });
                }
            }
        } catch (e) {
            Alert.alert('Hata', 'Kamera açılamadı.');
        }
    };

    const pickFromGallery = async () => {
        try {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!perm.granted) {
                Alert.alert(
                    'İzin Gerekli',
                    'Galeriden fotoğraf seçebilmek için izin vermelisin.'
                );
                return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                base64: true,
                quality: 0.6,
            });
            if (!res.canceled && res.assets?.length) {
                const a = res.assets[0];
                if (a?.base64) {
                    setPendingImage({
                        uri: a.uri,
                        base64: a.base64,
                        mimeType: a.mimeType || 'image/jpeg',
                    });
                }
            }
        } catch (e) {
            Alert.alert('Hata', 'Galeri açılamadı.');
        }
    };

    const handleAttachPhoto = () => {
        if (loading) return;
        Keyboard.dismiss();
        Alert.alert('Fotoğraf Ekle', 'Fotoğrafı nasıl eklemek istersin?', [
            { text: 'Kamerayla Çek', onPress: pickFromCamera },
            { text: 'Galeriden Seç', onPress: pickFromGallery },
            { text: 'Vazgeç', style: 'cancel' },
        ]);
    };

    /* ------------------------------ Gönderme ------------------------------ */
    const requestAssistantReply = async (sessionId, nextMessages, imagePayload = null) => {
        setLoadingId(sessionId);
        scrollToEnd();

        const controller = new AbortController();
        abortControllerRef.current = controller;

        const reply = await askAssistant(nextMessages, controller.signal, imagePayload);
        if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
        }
        if (reply?.aborted || controller.signal.aborted) {
            setLoadingId((cur) => (cur === sessionId ? null : cur));
            return;
        }

        const botMsg = {
            id: `a${Date.now()}`,
            role: 'assistant',
            text: reply.text,
            isError: reply.isError,
            action: reply.action ?? null,
            actionApplied: false,
            profileAction: reply.profileAction ?? null,
            profileActionApplied: false,
        };
        setSessions((prev) =>
            prev.map((s) =>
                s.id === sessionId
                    ? { ...s, updatedAt: Date.now(), messages: [...s.messages, botMsg] }
                    : s
            )
        );
        setLoadingId((cur) => (cur === sessionId ? null : cur));
    };

    const send = async (rawText, { forceNew = false } = {}) => {
        const attached = rawText === undefined ? pendingImage : null;
        const typedText = (rawText ?? input).trim();
        const text = typedText || (attached ? DEFAULT_IMAGE_PROMPT : '');
        if (!text || (!forceNew && loading)) return;

        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }

        const now = Date.now();
        const userMsg = {
            id: `u${now}`,
            role: 'user',
            text,
            ...(attached?.uri ? { imageUri: attached.uri } : {}),
        };
        const imagePayload = attached?.base64
            ? { base64: attached.base64, mimeType: attached.mimeType || 'image/jpeg' }
            : null;
        const createNew = forceNew || activeId === null;
        const sessionId = createNew ? `s${now}` : activeId;
        const next = createNew ? [userMsg] : [...messages, userMsg];

        if (createNew) {
            setSessions((prev) => [
                ...prev,
                { id: sessionId, title: text.slice(0, 32), updatedAt: now, messages: next },
            ]);
            setActiveId(sessionId);
        } else {
            setSessions((prev) =>
                prev.map((s) =>
                    s.id === sessionId ? { ...s, updatedAt: now, messages: next } : s
                )
            );
        }
        setEditingMsgId(null);
        setEditingText('');
        setInput('');
        if (attached) setPendingImage(null);

        await requestAssistantReply(sessionId, next, imagePayload);
    };

    const saveInlineEdit = async () => {
        const text = editingText.trim();
        if (!text || !editingMsgId || activeId === null) return;

        const editIdx = messages.findIndex((m) => m.id === editingMsgId);
        if (editIdx < 0) {
            cancelInlineEdit();
            return;
        }

        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }

        const now = Date.now();
        const sessionId = activeId;
        const updatedMsg = { ...messages[editIdx], text };
        const next = [...messages.slice(0, editIdx), updatedMsg];

        setSessions((prev) =>
            prev.map((s) =>
                s.id === sessionId
                    ? {
                          ...s,
                          title: editIdx === 0 ? text.slice(0, 32) : s.title,
                          updatedAt: now,
                          messages: next,
                      }
                    : s
            )
        );
        setEditingMsgId(null);
        setEditingText('');
        Keyboard.dismiss();

        await requestAssistantReply(sessionId, next);
    };

    const sendRef = useRef(send);
    sendRef.current = send;

    /* -------------------- Otomatik yorumlatma parametresi -------------------- */
    const autoPrompt = route?.params?.autoPrompt;
    useEffect(() => {
        if (!loaded || !autoPrompt) return;
        navigation?.setParams({ autoPrompt: undefined });
        sendRef.current(autoPrompt, { forceNew: true });
    }, [loaded, autoPrompt, navigation]);

    /* -------------------- Onaylı rutin aksiyonunu uygula -------------------- */
    const handleApplyAction = async (message) => {
        if (!message?.action || message.actionApplied || applyingId) return;
        setApplyingId(message.id);
        try {
            const state = await applyRoutineAction(message.action);
            const synced = await syncAllNotifications(state);
            await Promise.all([
                saveRoutines(synced.routines),
                saveGroups(synced.groups),
            ]);
            setSessions((prev) =>
                prev.map((s) => ({
                    ...s,
                    messages: s.messages.map((m) =>
                        m.id === message.id ? { ...m, actionApplied: true } : m
                    ),
                }))
            );
        } catch (e) {
            console.warn('Rutin aksiyonu uygulanamadı:', e);
            Alert.alert('Hata', 'Rutin güncellenirken bir sorun oluştu. Lütfen tekrar dene.');
        } finally {
            setApplyingId(null);
        }
    };

    /* -------------------- Onaylı cilt profilini uygula -------------------- */
    const handleApplyProfileAction = async (message) => {
        if (!message?.profileAction || message.profileActionApplied || applyingId) return;
        const lockKey = `profile:${message.id}`;
        setApplyingId(lockKey);
        try {
            await saveSkinProfile({
                skinType: message.profileAction.skinType,
                concerns: message.profileAction.concerns,
                notes: message.profileAction.notes,
            });
            setSessions((prev) =>
                prev.map((s) => ({
                    ...s,
                    messages: s.messages.map((m) =>
                        m.id === message.id ? { ...m, profileActionApplied: true } : m
                    ),
                }))
            );
        } catch (e) {
            console.warn('Cilt profili uygulanamadı:', e);
            Alert.alert('Hata', 'Cilt profili güncellenirken bir sorun oluştu. Lütfen tekrar dene.');
        } finally {
            setApplyingId(null);
        }
    };

    const sortedSessions = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
    const Wrapper = Platform.OS === 'ios' ? KeyboardAvoidingView : View;
    const wrapperProps =
        Platform.OS === 'ios'
            ? { behavior: 'padding', keyboardVerticalOffset: 90 }
            : {};

    return (
        <LinearGradient
            colors={COLORS.screenGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ flex: 1 }}
        >
            <Wrapper
                style={[styles.container, Platform.OS === 'android' && { paddingBottom: keyboardPad }]}
                {...wrapperProps}
            >
            {messages.length === 0 ? (
                <View style={styles.empty}>
                    <Ionicons name="sparkles-outline" size={40} color={COLORS.primary} />
                    <Text style={styles.emptyTitle}>Merhaba! Ben Cilt Asistanın 👋</Text>
                    <Text style={styles.emptyDesc}>
                        Cilt bakımı ve içerik uyumu hakkında soru sorabilir, sabah/akşam rutinini
                        doğrudan bana oluşturtup düzenletebilirsin.
                    </Text>
                    {QUICK_QUESTIONS.map((q) => (
                        <TouchableOpacity
                            key={q}
                            style={styles.chip}
                            onPress={() => handleQuickQuestion(q)}
                        >
                            <Text style={styles.chipText}>{q}</Text>
                        </TouchableOpacity>
                    ))}
                    {loading && <Text style={styles.typingStandalone}>Yazıyor...</Text>}
                </View>
            ) : (
                <FlatList
                    ref={listRef}
                    style={{ backgroundColor: 'transparent' }}
                    data={messages}
                    keyExtractor={(m) => m.id}
                    renderItem={({ item }) => (
                        <Bubble
                            message={item}
                            isEditing={item.role === 'user' && item.id === editingMsgId}
                            editingText={editingText}
                            onChangeEditingText={setEditingText}
                            onCancelEdit={cancelInlineEdit}
                            onSaveEdit={saveInlineEdit}
                            onLongPressMessage={openMessageMenu}
                            onPressImage={openImagePreview}
                            onApplyAction={handleApplyAction}
                            onApplyProfileAction={handleApplyProfileAction}
                            applyingId={applyingId}
                        />
                    )}
                    contentContainerStyle={styles.list}
                    keyboardShouldPersistTaps="handled"
                    onContentSizeChange={() => {
                        if (!editingMsgId) listRef.current?.scrollToEnd({ animated: true });
                    }}
                    ListFooterComponent={
                        loading ? (
                            <View style={[styles.row, styles.rowAssistant]}>
                                <View style={styles.bubbleAssistant}>
                                    <View style={styles.botIconBadge}>
                                        <Ionicons name="sparkles" size={13} color={COLORS.primary} />
                                    </View>
                                    <View style={styles.botTextWrap}>
                                        <Text style={styles.typing}>Yazıyor...</Text>
                                    </View>
                                </View>
                            </View>
                        ) : null
                    }
                />
            )}

            {copiedToast && (
                <View style={styles.toastWrap} pointerEvents="none">
                    <View style={styles.toast}>
                        <Ionicons name="checkmark-circle" size={16} color={COLORS.primaryText} />
                        <Text style={styles.toastText}>Kopyalandı</Text>
                    </View>
                </View>
            )}

            {pendingImage && (
                <View style={styles.pendingBar}>
                    <View style={styles.pendingThumbWrap}>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => openImagePreview(pendingImage.uri)}
                            accessibilityRole="imagebutton"
                            accessibilityLabel="Seçili fotoğrafı tam ekran görüntüle"
                        >
                            <Image
                                source={{ uri: pendingImage.uri }}
                                style={styles.pendingThumb}
                                resizeMode="cover"
                            />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.pendingRemoveBtn}
                            onPress={() => setPendingImage(null)}
                            hitSlop={6}
                            accessibilityLabel="Fotoğrafı kaldır"
                        >
                            <Ionicons name="close" size={13} color={COLORS.primaryText} />
                        </TouchableOpacity>
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={styles.pendingTitle}>Fotoğraf eklendi</Text>
                        <Text style={styles.pendingHint} numberOfLines={1}>
                            İstersen soru yaz ya da doğrudan gönder
                        </Text>
                    </View>
                </View>
            )}

            <View style={styles.inputBar}>
                <TouchableOpacity
                    style={[styles.attachBtn, loading && styles.attachBtnDisabled]}
                    onPress={handleAttachPhoto}
                    disabled={loading}
                    hitSlop={6}
                    accessibilityLabel="Fotoğraf ekle"
                >
                    <Ionicons
                        name="camera-outline"
                        size={22}
                        color={pendingImage ? COLORS.primary : COLORS.textSecondary}
                    />
                </TouchableOpacity>
                <TextInput
                    ref={inputRef}
                    style={styles.input}
                    placeholder="Cilt bakımıyla ilgili bir soru sor..."
                    placeholderTextColor={COLORS.textSecondary}
                    value={input}
                    onChangeText={setInput}
                    onFocus={() => scrollToEnd()}
                    multiline
                    maxLength={500}
                />
                {loading ? (
                    <TouchableOpacity
                        style={styles.stopBtn}
                        onPress={stopGeneration}
                        accessibilityLabel="Yanıtı durdur"
                    >
                        <Ionicons name="stop" size={18} color={COLORS.primaryText} />
                    </TouchableOpacity>
                ) : (
                    <TouchableOpacity
                        style={[
                            styles.sendBtn,
                            !(input.trim() || pendingImage) && styles.sendBtnOff,
                        ]}
                        onPress={() => send()}
                        disabled={!(input.trim() || pendingImage)}
                    >
                        <Ionicons name="send" size={18} color={COLORS.primaryText} />
                    </TouchableOpacity>
                )}
            </View>

            {/* Tam ekran fotoğraf önizleme modalı */}
            <Modal
                visible={Boolean(previewImageUri)}
                transparent={true}
                animationType="fade"
                statusBarTranslucent={true}
                onRequestClose={closeImagePreview}
            >
                <Pressable style={styles.imagePreviewOverlay} onPress={closeImagePreview}>
                    <TouchableOpacity
                        style={[
                            styles.imagePreviewCloseBtn,
                            { top: Math.max(48, insets.top + 12) },
                        ]}
                        onPress={closeImagePreview}
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel="Önizlemeyi kapat"
                    >
                        <Ionicons name="close" size={26} color="#FFFFFF" />
                    </TouchableOpacity>
                    {previewError ? (
                        <View style={styles.imagePreviewErrorWrap}>
                            <Ionicons
                                name="image-outline"
                                size={40}
                                color="rgba(255, 255, 255, 0.7)"
                            />
                            <Text style={styles.imagePreviewErrorText}>
                                Fotoğraf artık cihazda bulunamadı.
                            </Text>
                        </View>
                    ) : (
                        !!previewImageUri && (
                            <Image
                                source={{ uri: previewImageUri }}
                                style={styles.imagePreviewImg}
                                resizeMode="contain"
                                onError={() => setPreviewError(true)}
                            />
                        )
                    )}
                </Pressable>
            </Modal>

            {/* Mesaj uzun basma menüsü */}
            <Modal
                visible={!!menuMessage}
                transparent
                animationType="fade"
                statusBarTranslucent
                onRequestClose={() => setMenuMessage(null)}
            >
                <View style={styles.menuOverlay}>
                    <Pressable
                        style={StyleSheet.absoluteFill}
                        onPress={() => setMenuMessage(null)}
                    />
                    <View style={styles.menuSheet}>
                        <TouchableOpacity style={styles.menuItem} onPress={handleCopyMessage}>
                            <Ionicons name="copy-outline" size={20} color={COLORS.text} />
                            <Text style={styles.menuItemText}>Kopyala</Text>
                        </TouchableOpacity>
                        {menuMessage?.role === 'user' && (
                            <TouchableOpacity
                                style={[styles.menuItem, styles.menuItemBorder]}
                                onPress={handleStartInlineEdit}
                            >
                                <Ionicons name="create-outline" size={20} color={COLORS.primary} />
                                <Text style={[styles.menuItemText, { color: COLORS.primary }]}>
                                    Düzenle
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            </Modal>

            {/* Tam ekran sola kaydırarak kapanan sohbet geçmişi çekmecesi */}
            <Modal
                visible={drawerVisible}
                transparent
                animationType="none"
                statusBarTranslucent
                onRequestClose={closeDrawer}
            >
                <View
                    style={styles.modalRoot}
                    collapsable={false}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchEnd}
                >
                    <Animated.View
                        style={[
                            styles.drawer,
                            {
                                width: DRAWER_WIDTH,
                                paddingTop: insets.top + 16,
                                paddingBottom: insets.bottom + 16,
                                transform: [{ translateX: slide }],
                            },
                        ]}
                    >
                        <View style={styles.drawerHeader}>
                            <Text style={styles.drawerTitle}>Sohbet Geçmişi</Text>
                            <TouchableOpacity onPress={closeDrawer} hitSlop={10}>
                                <Ionicons name="close" size={26} color={COLORS.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                            style={styles.newChatBtn}
                            onPress={() => {
                                startNewChat();
                                closeDrawer();
                            }}
                        >
                            <Text style={styles.newChatText}>+ Yeni Sohbet</Text>
                        </TouchableOpacity>

                        <FlatList
                            data={sortedSessions}
                            keyExtractor={(s) => s.id}
                            ListEmptyComponent={
                                <Text style={styles.drawerEmpty}>Henüz kayıtlı sohbet yok.</Text>
                            }
                            renderItem={({ item }) => {
                                const active = item.id === activeId;
                                return (
                                    <TouchableOpacity
                                        style={[styles.sessionRow, active && styles.sessionRowActive]}
                                        onPress={() => selectSession(item.id)}
                                    >
                                        <Text
                                            style={[styles.sessionTitle, active && styles.sessionTitleActive]}
                                            numberOfLines={1}
                                        >
                                            {item.title}
                                        </Text>
                                        <TouchableOpacity onPress={() => deleteSession(item.id)} hitSlop={8}>
                                            <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                                        </TouchableOpacity>
                                    </TouchableOpacity>
                                );
                            }}
                        />
                    </Animated.View>
                </View>
            </Modal>
            </Wrapper>
        </LinearGradient>
    );
}

const createStyles = (COLORS) => StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent' },
    headerBtn: { paddingHorizontal: 14 },
    empty: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { fontSize: 18, fontFamily: FONT.bold, color: COLORS.text, marginTop: 12 },
    emptyDesc: {
        fontFamily: FONT.regular, fontSize: 14,
        color: COLORS.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        marginBottom: 20,
        lineHeight: 20,
    },
    chip: {
        alignSelf: 'stretch',
        backgroundColor: COLORS.surface,
        borderWidth: 1,
        borderColor: COLORS.primary,
        borderRadius: 999,
        paddingVertical: 12,
        paddingHorizontal: 16,
        marginBottom: 10,
    },
    chipText: { color: COLORS.primary, fontFamily: FONT.semibold, fontSize: 14, textAlign: 'center' },
    list: { paddingHorizontal: 16, paddingVertical: 14 },
    messageGroup: { marginBottom: 14 },
    row: { flexDirection: 'row', width: '100%' },
    rowUser: { justifyContent: 'flex-end' },
    rowAssistant: { justifyContent: 'flex-start' },
    bubble: { maxWidth: '82%', paddingVertical: 11, paddingHorizontal: 15, borderRadius: 20 },
    bubbleUser: { backgroundColor: COLORS.primary, borderBottomRightRadius: 6 },
    bubbleImage: {
        width: 176,
        height: 140,
        borderRadius: 12,
        marginBottom: 8,
        backgroundColor: COLORS.surfaceSoft,
    },
    bubbleAssistant: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'flex-start',
        backgroundColor: 'transparent',
        borderWidth: 0,
        paddingVertical: 4,
        paddingHorizontal: 2,
    },
    botIconBadge: {
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: COLORS.primarySoft,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
        marginTop: 1,
        flexShrink: 0,
    },
    botTextWrap: {
        flex: 1,
        flexShrink: 1,
    },
    bubbleError: {
        backgroundColor: COLORS.dangerSoft,
        borderWidth: 0,
        borderRadius: 18,
        paddingVertical: 12,
        paddingHorizontal: 15,
        maxWidth: '92%',
    },
    bubbleText: { fontFamily: FONT.regular, fontSize: 15, lineHeight: 22, color: COLORS.text },
    bubbleTextAssistant: {
        fontFamily: FONT.regular,
        fontSize: 15,
        lineHeight: 23,
        color: COLORS.text,
        flexShrink: 1,
    },
    bubbleTextUser: { color: COLORS.primaryText },
    bubbleTextError: { color: COLORS.danger, lineHeight: 22 },
    inlineEditCard: {
        width: '92%',
        backgroundColor: COLORS.surface,
        borderRadius: 22,
        borderWidth: 1.5,
        borderColor: COLORS.primary,
        padding: 18,
    },
    inlineEditInput: { backgroundColor: COLORS.surfaceSoft,
        fontFamily: FONT.regular, fontSize: 15,
        lineHeight: 21,
        color: COLORS.text,
        minHeight: 44,
        maxHeight: 160,
        textAlignVertical: 'top',
        padding: 0,
    },
    inlineEditActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        marginTop: 10,
    },
    inlineCancelBtn: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: COLORS.background,
        borderWidth: 1,
        borderColor: COLORS.border,
        marginRight: 8,
    },
    inlineCancelText: { fontSize: 13, fontFamily: FONT.semibold, color: COLORS.textSecondary },
    inlineSaveBtn: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: COLORS.primary,
    },
    inlineSaveBtnOff: { backgroundColor: COLORS.border },
    inlineSaveText: { fontSize: 13, fontFamily: FONT.bold, color: COLORS.primaryText },
    menuOverlay: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 28,
    },
    menuSheet: {
        width: '100%',
        maxWidth: 320,
        backgroundColor: COLORS.surface,
        borderRadius: 22,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: COLORS.border,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 18,
        paddingVertical: 15,
    },
    menuItemBorder: {
        borderTopWidth: 1,
        borderTopColor: COLORS.border,
    },
    menuItemText: {
        marginLeft: 12,
        fontSize: 15,
        fontFamily: FONT.semibold,
        color: COLORS.text,
    },
    toastWrap: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 76,
        alignItems: 'center',
    },
    toast: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.text,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 20,
    },
    toastText: {
        marginLeft: 6,
        color: COLORS.primaryText,
        fontSize: 13,
        fontFamily: FONT.semibold,
    },
    actionCard: {
        marginTop: 8,
        maxWidth: '94%',
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: COLORS.border,
        padding: 18,
    },
    actionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    actionSummary: {
        flex: 1,
        marginLeft: 6,
        fontSize: 14,
        fontFamily: FONT.bold,
        color: COLORS.text,
    },
    actionSteps: { marginBottom: 10 },
    actionStepRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 4 },
    actionStepBullet: {
        width: 14,
        fontSize: 14,
        fontFamily: FONT.bold,
        color: COLORS.primary,
    },
    actionStepName: { fontSize: 13, fontFamily: FONT.semibold, color: COLORS.text, lineHeight: 18 },
    actionStepLinked: { fontSize: 11, fontFamily: FONT.bold, color: COLORS.primary },
    actionStepDays: { fontFamily: FONT.regular, color: COLORS.textSecondary },
    actionStepNote: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 1, lineHeight: 16 },
    applyBtn: {
        backgroundColor: COLORS.primary,
        borderRadius: 999,
        paddingVertical: 11,
        alignItems: 'center',
    },
    applyBtnDone: {
        backgroundColor: COLORS.primaryLight,
        borderWidth: 1,
        borderColor: COLORS.primary,
    },
    applyBtnText: { color: COLORS.primaryText, fontSize: 14, fontFamily: FONT.bold },
    applyBtnDoneText: { color: COLORS.primary },
    profilePreview: { marginBottom: 10 },
    profileRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
    profileLabel: { fontSize: 12, fontFamily: FONT.semibold, color: COLORS.textSecondary, marginRight: 6 },
    profileBadge: {
        backgroundColor: COLORS.primaryLight,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
    },
    profileBadgeText: { fontSize: 12, fontFamily: FONT.bold, color: COLORS.primary },
    profileConcernsWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 },
    profileConcernChip: {
        backgroundColor: COLORS.background,
        borderWidth: 1,
        borderColor: COLORS.border,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        marginRight: 6,
        marginBottom: 4,
    },
    profileConcernText: { fontSize: 11, fontFamily: FONT.semibold, color: COLORS.text },
    typing: { fontFamily: FONT.regular, fontSize: 14, lineHeight: 24, color: COLORS.textSecondary, fontStyle: 'italic' },
    typingStandalone: {
        fontFamily: FONT.regular, marginTop: 8,
        fontSize: 14,
        color: COLORS.textSecondary,
        fontStyle: 'italic',
    },
    pendingBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 6,
        backgroundColor: COLORS.surface,
        borderTopWidth: 1,
        borderTopColor: COLORS.border,
    },
    pendingThumbWrap: {
        position: 'relative',
    },
    pendingThumb: {
        width: 56,
        height: 56,
        borderRadius: 12,
        backgroundColor: COLORS.surfaceSoft,
        borderWidth: 1,
        borderColor: COLORS.border,
    },
    pendingRemoveBtn: {
        position: 'absolute',
        top: -6,
        right: -6,
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: COLORS.primary,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        borderColor: COLORS.surface,
    },
    pendingTitle: {
        fontSize: 13,
        fontFamily: FONT.semibold,
        color: COLORS.text,
    },
    pendingHint: {
        fontSize: 11.5,
        fontFamily: FONT.regular,
        color: COLORS.textSecondary,
        marginTop: 2,
    },
    inputBar: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        padding: 12,
        backgroundColor: COLORS.surface,
        borderTopWidth: 1,
        borderTopColor: COLORS.border,
    },
    attachBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        marginRight: 8,
        backgroundColor: COLORS.surfaceSoft,
        borderWidth: 1,
        borderColor: COLORS.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    attachBtnDisabled: { opacity: 0.45 },
    input: {
        fontFamily: FONT.regular, flex: 1,
        maxHeight: 110,
        backgroundColor: COLORS.surfaceSoft,
        borderWidth: 1,
        borderColor: COLORS.border,
        borderRadius: 20,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 15,
        color: COLORS.text,
    },
    sendBtn: {
        width: 42,
        height: 42,
        borderRadius: 21,
        marginLeft: 8,
        backgroundColor: COLORS.primary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sendBtnOff: { backgroundColor: COLORS.border },
    stopBtn: {
        width: 42,
        height: 42,
        borderRadius: 21,
        marginLeft: 8,
        backgroundColor: COLORS.danger,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modalRoot: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.01)',
    },
    drawer: {
        flex: 1,
        backgroundColor: COLORS.surface,
        paddingHorizontal: 20,
    },
    drawerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 14,
    },
    drawerTitle: { fontSize: 22, fontFamily: FONT.bold, color: COLORS.text },
    newChatBtn: {
        backgroundColor: COLORS.primary,
        borderRadius: 999,
        paddingVertical: 12,
        alignItems: 'center',
        marginBottom: 16,
    },
    newChatText: { color: COLORS.primaryText, fontFamily: FONT.bold, fontSize: 15 },
    drawerEmpty: { color: COLORS.textSecondary, textAlign: 'center', marginTop: 24 },
    sessionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        paddingHorizontal: 14,
        borderRadius: 12,
        marginBottom: 6,
    },
    sessionRowActive: { backgroundColor: COLORS.primaryLight },
    sessionTitle: { fontFamily: FONT.regular, flex: 1, fontSize: 15, color: COLORS.text, marginRight: 10 },
    sessionTitleActive: { color: COLORS.primary, fontFamily: FONT.bold },
    imagePreviewOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.92)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    imagePreviewCloseBtn: {
        position: 'absolute',
        right: 20,
        zIndex: 2,
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: 'rgba(255, 255, 255, 0.16)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    imagePreviewImg: {
        width: '100%',
        height: '82%',
    },
    imagePreviewErrorWrap: {
        paddingHorizontal: 32,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
    },
    imagePreviewErrorText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontFamily: FONT.medium,
        textAlign: 'center',
        lineHeight: 22,
    },
});
