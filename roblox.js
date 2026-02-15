const instructions = document.getElementById('instructions');

let scene, camera, renderer, raycaster, mouse;
let player = { 
    x: 0, 
    y: 2, 
    z: 0, 
    speed: 0.07, 
    height: 1.8,
    velocityY: 0,
    onGround: false,
    canJump: true,
    flying: false,
    flySpeed: 0.12,
    health: 100,
    hunger: 100,
    maxHealth: 100,
    maxHunger: 100,
    inventory: {}
};
let yaw = 0, pitch = 0;
const keys = {};
let gameStarted = false;
let canvas = null;
let selectedBlock = 0;
let world = [];
let animals = [];
let droppedItems = [];
let inventoryOpen = false;
let lastJumpTime = 0;
let gameMode = null;
let hungerTimer = 0;
let healthTimer = 0;
let lastBreakTime = 0;
let chatOpen = false;
let chatMessages = [];
let chatMessageTimeout = null;

// Мультиплеер P2P
let peer = null;
let myPeerId = null;
let connections = [];
let otherPlayers = new Map();
let isMultiplayer = false;
let multiplayerReady = false;
let playerNickname = '';

// Проверка параметров URL при загрузке
window.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const nickname = urlParams.get('nick') || urlParams.get('nickname');
    const mode = urlParams.get('mode');
    const roomId = urlParams.get('room') || urlParams.get('id');
    const autostart = urlParams.get('autostart');
    
    if (nickname) {
        playerNickname = nickname;
        document.getElementById('player-nickname-input').value = nickname;
        
        // Автоматически продолжаем
        if (autostart === 'true' || mode || roomId) {
            setTimeout(() => {
                document.getElementById('continue-btn').click();
                
                // Если указан режим, выбираем его
                if (mode === 'creative' || mode === 'survival') {
                    setTimeout(() => {
                        document.getElementById(mode + '-mode').click();
                        
                        // Автоматически запускаем игру
                        if (autostart === 'true' || roomId) {
                            setTimeout(() => {
                                document.getElementById('start-game').click();
                                
                                // Показываем ID комнаты
                                if (roomId) {
                                    setTimeout(() => {
                                        addChatMessage(`🎮 Комната: ${roomId}`, 'system');
                                        addChatMessage('Вы присоединились к игре!', 'system');
                                    }, 1000);
                                }
                            }, 500);
                        }
                    }, 500);
                }
            }, 500);
        }
    }
});

// Камера
let cameraMode = 'first'; // 'first' или 'third'
let playerModel = null;
const BLOCK_SIZE = 1;
const GRAVITY = -0.02;
const JUMP_FORCE = 0.3;
const DOUBLE_JUMP_TIME = 300;
const BREAK_COOLDOWN = 1000;
const PICKUP_DISTANCE = 2;

// Оптимизация: переиспользуемые ресурсы
const blockGeometries = [];
const blockMaterials = [];

const blockTypes = [
    { color: 0x8B4513, name: 'Дерево', light: false },
    { color: 0x808080, name: 'Камень', light: false },
    { color: 0x228B22, name: 'Трава', light: false },
    { color: 0xFF0000, name: 'Красный', light: false },
    { color: 0x4169E1, name: 'Синий', light: false },
    { color: 0xFFD700, name: 'Золото', light: false },
    { color: 0x8B4726, name: 'Кирпич', light: false },
    { color: 0xFFFFFF, name: 'Снег', light: false },
    { color: 0x000000, name: 'Обсидиан', light: false },
    { color: 0xFF69B4, name: 'Розовый', light: false }
];

function initThree() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB);
    scene.fog = new THREE.Fog(0x87CEEB, 0, 150);
    
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(player.x, player.y + player.height, player.z);
    
    renderer = new THREE.WebGLRenderer({ 
        antialias: true,
        powerPreference: "high-performance"
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('game').appendChild(renderer.domElement);
    
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    
    const sunLight = new THREE.DirectionalLight(0xffffff, 0.8);
    sunLight.position.set(50, 100, 50);
    sunLight.castShadow = true;
    sunLight.shadow.camera.left = -100;
    sunLight.shadow.camera.right = 100;
    sunLight.shadow.camera.top = 100;
    sunLight.shadow.camera.bottom = -100;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.far = 200;
    scene.add(sunLight);
    
    raycaster = new THREE.Raycaster();
    raycaster.far = 10;
    mouse = new THREE.Vector2(0, 0);
    
    // Создаём переиспользуемые геометрии и материалы
    initBlockResources();
    
    createWorld();
    createInventory();
    createPlayerModel();
}

function initBlockResources() {
    // Одна геометрия для всех блоков
    const sharedGeometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
    
    // Создаём материалы для каждого типа блока
    blockTypes.forEach((blockType, index) => {
        blockGeometries[index] = sharedGeometry;
        blockMaterials[index] = new THREE.MeshLambertMaterial({ 
            color: blockType.color 
        });
    });
}

function createWorld() {
    const groundSize = 50;
    
    console.log('Генерация мира...');
    
    // Создаём большую плоскую платформу
    for (let x = -groundSize; x <= groundSize; x++) {
        for (let z = -groundSize; z <= groundSize; z++) {
            createBlock(x, 0, z, 2); // Трава
        }
    }
    
    // Добавляем деревья (ствол + крона)
    const treeCount = 25;
    for (let i = 0; i < treeCount; i++) {
        const x = Math.floor(Math.random() * (groundSize * 2 - 20)) - groundSize + 10;
        const z = Math.floor(Math.random() * (groundSize * 2 - 20)) - groundSize + 10;
        
        if (Math.abs(x) < 5 && Math.abs(z) < 5) continue;
        
        const trunkHeight = 4 + Math.floor(Math.random() * 2);
        
        for (let y = 1; y <= trunkHeight; y++) {
            createBlock(x, y, z, 0);
        }
        
        const crownY = trunkHeight + 1;
        const crownSize = 2;
        
        for (let dx = -crownSize; dx <= crownSize; dx++) {
            for (let dz = -crownSize; dz <= crownSize; dz++) {
                for (let dy = 0; dy < 2; dy++) {
                    const dist = Math.sqrt(dx * dx + dz * dz + dy * dy);
                    if (dist <= crownSize && Math.random() > 0.3) {
                        createBlock(x + dx, crownY + dy, z + dz, 2);
                    }
                }
            }
        }
    }
    
    // Добавляем каменные образования
    const rockCount = 10;
    for (let i = 0; i < rockCount; i++) {
        const x = Math.floor(Math.random() * (groundSize * 2 - 20)) - groundSize + 10;
        const z = Math.floor(Math.random() * (groundSize * 2 - 20)) - groundSize + 10;
        
        if (Math.abs(x) < 5 && Math.abs(z) < 5) continue;
        
        const height = 2 + Math.floor(Math.random() * 2);
        for (let y = 1; y <= height; y++) {
            createBlock(x, y, z, 1);
            
            if (y > 1 && Math.random() > 0.6) {
                const dx = Math.random() > 0.5 ? 1 : -1;
                const dz = Math.random() > 0.5 ? 1 : -1;
                if (Math.random() > 0.5) {
                    createBlock(x + dx, y, z, 1);
                } else {
                    createBlock(x, y, z + dz, 1);
                }
            }
        }
    }
    
    // Создаём животных
    createAnimals();
    
    console.log(`Мир создан: ${world.length} блоков, ${animals.length} животных`);
}

function createAnimals() {
    const animalCount = 20;
    const groundSize = 50;
    const animalTypes = ['cow', 'pig', 'sheep', 'chicken'];
    
    for (let i = 0; i < animalCount; i++) {
        const x = Math.floor(Math.random() * (groundSize * 2 - 30)) - groundSize + 15;
        const z = Math.floor(Math.random() * (groundSize * 2 - 30)) - groundSize + 15;
        
        if (Math.abs(x) < 10 && Math.abs(z) < 10) continue;
        
        // Находим высоту земли в этой точке
        let groundY = 1; // Базовая высота
        for (let block of world) {
            const bx = block.position.x;
            const by = block.position.y;
            const bz = block.position.z;
            
            // Проверяем блоки в этой позиции
            if (Math.abs(bx - x) < 0.5 && Math.abs(bz - z) < 0.5) {
                if (by >= groundY) {
                    groundY = by + 1;
                }
            }
        }
        
        const type = animalTypes[Math.floor(Math.random() * animalTypes.length)];
        const animal = createAnimal(x, groundY, z, type);
        animals.push(animal);
    }
}

function createAnimal(x, y, z, type = 'cow') {
    const group = new THREE.Group();
    let bodyColor, bodySize, headSize, legHeight, health, speed;
    
    // Настройки для разных типов животных
    switch(type) {
        case 'cow':
            bodyColor = 0xFFFFFF; // Белая корова
            bodySize = { w: 0.9, h: 0.7, d: 1.3 };
            headSize = { w: 0.6, h: 0.6, d: 0.6 };
            legHeight = 0.5;
            health = 30;
            speed = 0.015;
            break;
        case 'pig':
            bodyColor = 0xFFB6C1; // Розовая свинья
            bodySize = { w: 0.8, h: 0.6, d: 1.0 };
            headSize = { w: 0.5, h: 0.4, d: 0.5 };
            legHeight = 0.35;
            health = 25;
            speed = 0.02;
            break;
        case 'sheep':
            bodyColor = 0xF5F5DC; // Бежевая овца
            bodySize = { w: 0.85, h: 0.65, d: 1.1 };
            headSize = { w: 0.45, h: 0.45, d: 0.45 };
            legHeight = 0.4;
            health = 20;
            speed = 0.018;
            break;
        case 'chicken':
            bodyColor = 0xFFFFFF; // Белая курица
            bodySize = { w: 0.5, h: 0.5, d: 0.6 };
            headSize = { w: 0.3, h: 0.3, d: 0.3 };
            legHeight = 0.3;
            health = 15;
            speed = 0.025;
            break;
        default:
            bodyColor = 0x8B4513;
            bodySize = { w: 0.8, h: 0.6, d: 1.2 };
            headSize = { w: 0.5, h: 0.5, d: 0.5 };
            legHeight = 0.4;
            health = 20;
            speed = 0.02;
    }
    
    // Тело
    const bodyGeo = new THREE.BoxGeometry(bodySize.w, bodySize.h, bodySize.d);
    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = legHeight + bodySize.h / 2;
    body.castShadow = true;
    group.add(body);
    
    // Голова
    const headGeo = new THREE.BoxGeometry(headSize.w, headSize.h, headSize.d);
    const headMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, legHeight + bodySize.h / 2, bodySize.d / 2 + headSize.d / 2);
    head.castShadow = true;
    group.add(head);
    
    // Особенности для разных животных
    if (type === 'cow') {
        // Пятна на корове
        const spotGeo = new THREE.BoxGeometry(0.3, 0.3, 0.4);
        const spotMat = new THREE.MeshLambertMaterial({ color: 0x000000 });
        const spot1 = new THREE.Mesh(spotGeo, spotMat);
        spot1.position.set(0.3, legHeight + bodySize.h / 2, 0.2);
        group.add(spot1);
        const spot2 = new THREE.Mesh(spotGeo, spotMat);
        spot2.position.set(-0.3, legHeight + bodySize.h / 2, -0.2);
        group.add(spot2);
        
        // Рога
        const hornGeo = new THREE.BoxGeometry(0.1, 0.2, 0.1);
        const hornMat = new THREE.MeshLambertMaterial({ color: 0x8B4513 });
        const horn1 = new THREE.Mesh(hornGeo, hornMat);
        horn1.position.set(-0.2, legHeight + bodySize.h / 2 + 0.4, bodySize.d / 2 + headSize.d / 2);
        group.add(horn1);
        const horn2 = new THREE.Mesh(hornGeo, hornMat);
        horn2.position.set(0.2, legHeight + bodySize.h / 2 + 0.4, bodySize.d / 2 + headSize.d / 2);
        group.add(horn2);
    } else if (type === 'pig') {
        // Пятачок
        const snoutGeo = new THREE.BoxGeometry(0.3, 0.2, 0.15);
        const snoutMat = new THREE.MeshLambertMaterial({ color: 0xFF69B4 });
        const snout = new THREE.Mesh(snoutGeo, snoutMat);
        snout.position.set(0, legHeight + bodySize.h / 2, bodySize.d / 2 + headSize.d);
        group.add(snout);
    } else if (type === 'chicken') {
        // Гребешок
        const combGeo = new THREE.BoxGeometry(0.15, 0.25, 0.1);
        const combMat = new THREE.MeshLambertMaterial({ color: 0xFF0000 });
        const comb = new THREE.Mesh(combGeo, combMat);
        comb.position.set(0, legHeight + bodySize.h / 2 + 0.25, bodySize.d / 2 + headSize.d / 2);
        group.add(comb);
        
        // Клюв
        const beakGeo = new THREE.BoxGeometry(0.15, 0.1, 0.2);
        const beakMat = new THREE.MeshLambertMaterial({ color: 0xFFA500 });
        const beak = new THREE.Mesh(beakGeo, beakMat);
        beak.position.set(0, legHeight + bodySize.h / 2, bodySize.d / 2 + headSize.d);
        group.add(beak);
    }
    
    // Ноги с анимацией
    const legGeo = new THREE.BoxGeometry(0.15, legHeight, 0.15);
    const legMat = new THREE.MeshLambertMaterial({ color: type === 'chicken' ? 0xFFA500 : bodyColor });
    const legs = [];
    const legPositions = [
        [-bodySize.w / 3, legHeight / 2, bodySize.d / 3],
        [bodySize.w / 3, legHeight / 2, bodySize.d / 3],
        [-bodySize.w / 3, legHeight / 2, -bodySize.d / 3],
        [bodySize.w / 3, legHeight / 2, -bodySize.d / 3]
    ];
    
    legPositions.forEach(pos => {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(...pos);
        leg.castShadow = true;
        group.add(leg);
        legs.push(leg);
    });
    
    group.position.set(x, y, z);
    scene.add(group);
    
    return {
        mesh: group,
        legs: legs,
        x: x,
        y: y,
        z: z,
        vx: (Math.random() - 0.5) * speed,
        vz: (Math.random() - 0.5) * speed,
        health: health,
        maxHealth: health,
        alive: true,
        type: type,
        speed: speed,
        walkCycle: 0,
        idleTime: 0,
        targetIdleTime: Math.random() * 200 + 100
    };
}

function updateAnimals() {
    animals.forEach(animal => {
        if (!animal.alive) return;
        
        // Система простого ИИ: стояние и ходьба
        if (animal.idleTime > 0) {
            // Животное стоит
            animal.idleTime--;
            animal.vx = 0;
            animal.vz = 0;
        } else if (animal.idleTime === 0) {
            // Начинаем двигаться
            animal.vx = (Math.random() - 0.5) * animal.speed;
            animal.vz = (Math.random() - 0.5) * animal.speed;
            animal.idleTime = -1;
            animal.targetIdleTime = Math.random() * 200 + 100;
        }
        
        // Движение
        const isMoving = Math.abs(animal.vx) > 0.001 || Math.abs(animal.vz) > 0.001;
        
        if (isMoving) {
            const newX = animal.x + animal.vx;
            const newZ = animal.z + animal.vz;
            
            // Проверка столкновений с блоками
            let canMove = true;
            for (let block of world) {
                const bx = block.position.x;
                const by = block.position.y;
                const bz = block.position.z;
                
                if (Math.abs(bx - newX) > 2 || Math.abs(by - animal.y) > 2 || Math.abs(bz - newZ) > 2) {
                    continue;
                }
                
                if (Math.abs(bx - newX) < 0.8 && Math.abs(by - animal.y) < 1 && Math.abs(bz - newZ) < 0.8) {
                    canMove = false;
                    break;
                }
            }
            
            if (canMove) {
                animal.x = newX;
                animal.z = newZ;
            } else {
                // Меняем направление при столкновении
                animal.vx = (Math.random() - 0.5) * animal.speed;
                animal.vz = (Math.random() - 0.5) * animal.speed;
            }
            
            // Анимация ходьбы
            animal.walkCycle += 0.15;
            if (animal.legs) {
                animal.legs[0].position.y = 0.2 + Math.sin(animal.walkCycle) * 0.1;
                animal.legs[1].position.y = 0.2 + Math.sin(animal.walkCycle + Math.PI) * 0.1;
                animal.legs[2].position.y = 0.2 + Math.sin(animal.walkCycle + Math.PI) * 0.1;
                animal.legs[3].position.y = 0.2 + Math.sin(animal.walkCycle) * 0.1;
            }
            
            // Случайная остановка
            if (Math.random() < 0.005) {
                animal.idleTime = animal.targetIdleTime;
            }
        }
        
        // Гравитация для животных - плавное выравнивание
        let targetY = 0; // Минимальная высота (если нет блоков)
        let foundGround = false;
        
        // Находим высоту земли под животным
        for (let block of world) {
            const bx = block.position.x;
            const by = block.position.y;
            const bz = block.position.z;
            
            // Проверяем только блоки под животным (в радиусе 0.5 блока)
            if (Math.abs(bx - animal.x) < 0.5 && Math.abs(bz - animal.z) < 0.5) {
                // Берем самый высокий блок под животным
                if (by > targetY && by <= animal.y + 1) {
                    targetY = by + 1;
                    foundGround = true;
                }
            }
        }
        
        // Если земли нет, падаем
        if (!foundGround) {
            animal.y -= 0.1;
            if (animal.y < 0) {
                animal.y = 1; // Телепорт на базовую высоту
            }
        } else {
            // Плавное опускание/поднятие к целевой высоте
            const heightDiff = targetY - animal.y;
            if (Math.abs(heightDiff) > 0.05) {
                animal.y += heightDiff * 0.3; // Плавное движение
            } else {
                animal.y = targetY; // Фиксируем позицию
            }
        }
        
        // Ограничение области
        if (Math.abs(animal.x) > 45) {
            animal.vx *= -1;
            animal.x = Math.sign(animal.x) * 44;
        }
        if (Math.abs(animal.z) > 45) {
            animal.vz *= -1;
            animal.z = Math.sign(animal.z) * 44;
        }
        
        // Обновление позиции
        animal.mesh.position.x = animal.x;
        animal.mesh.position.y = animal.y;
        animal.mesh.position.z = animal.z;
        
        // Плавный поворот в сторону движения
        if (isMoving) {
            const targetRotation = Math.atan2(animal.vx, animal.vz);
            animal.mesh.rotation.y = targetRotation;
        }
    });
}

function createBlock(x, y, z, type) {
    const geometry = blockGeometries[type] || blockGeometries[0];
    const material = blockMaterials[type] || blockMaterials[0];
    
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { blockType: type, x, y, z };
    scene.add(mesh);
    world.push(mesh);
    
    // Если это факел, добавляем точечный источник света
    const blockType = blockTypes[type];
    if (blockType && blockType.light) {
        const light = new THREE.PointLight(0xFFAA00, 1.5, 10);
        light.position.set(x, y, z);
        light.castShadow = true;
        light.shadow.mapSize.width = 512;
        light.shadow.mapSize.height = 512;
        scene.add(light);
        mesh.userData.light = light;
    }
}

function createDroppedItem(x, y, z, blockType) {
    const geometry = blockGeometries[blockType] || blockGeometries[0];
    const material = blockMaterials[blockType] || blockMaterials[0];
    
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(0.3, 0.3, 0.3);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    
    scene.add(mesh);
    
    const item = {
        mesh: mesh,
        x: x,
        y: y,
        z: z,
        vx: (Math.random() - 0.5) * 0.1,
        vy: 0.2,
        vz: (Math.random() - 0.5) * 0.1,
        blockType: blockType,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.1,
        lifetime: 0
    };
    
    droppedItems.push(item);
    return item;
}

function updateDroppedItems() {
    for (let i = droppedItems.length - 1; i >= 0; i--) {
        const item = droppedItems[i];
        
        // Физика предмета
        item.vy += GRAVITY * 0.5; // Меньше гравитация для предметов
        item.x += item.vx;
        item.y += item.vy;
        item.z += item.vz;
        
        // Трение
        item.vx *= 0.95;
        item.vz *= 0.95;
        
        // Проверка столкновения с землёй
        let onGround = false;
        for (let block of world) {
            const bx = block.position.x;
            const by = block.position.y;
            const bz = block.position.z;
            
            // Быстрая проверка расстояния
            if (Math.abs(bx - item.x) > 1 || Math.abs(by - item.y) > 1 || Math.abs(bz - item.z) > 1) {
                continue;
            }
            
            // Проверка столкновения
            if (item.x > bx - 0.5 && item.x < bx + 0.5 &&
                item.y > by - 0.5 && item.y < by + 0.5 &&
                item.z > bz - 0.5 && item.z < bz + 0.5) {
                
                // Предмет на блоке
                item.y = by + 0.65;
                item.vy = 0;
                item.vx *= 0.8;
                item.vz *= 0.8;
                onGround = true;
                break;
            }
        }
        
        // Ограничение падения
        if (item.y < 0.5) {
            item.y = 0.65;
            item.vy = 0;
            onGround = true;
        }
        
        // Вращение
        item.rotation += item.rotationSpeed;
        item.mesh.rotation.y = item.rotation;
        
        // Обновление позиции
        item.mesh.position.set(item.x, item.y, item.z);
        
        // Проверка подбора игроком
        const dist = Math.sqrt(
            Math.pow(player.x - item.x, 2) +
            Math.pow(player.y - item.y, 2) +
            Math.pow(player.z - item.z, 2)
        );
        
        if (dist < PICKUP_DISTANCE) {
            // Подбираем предмет
            if (!player.inventory[item.blockType]) {
                player.inventory[item.blockType] = 0;
            }
            player.inventory[item.blockType]++;
            
            scene.remove(item.mesh);
            droppedItems.splice(i, 1);
            
            // Звук подбора
            playPickupSound();
            console.log(`Подобран: ${blockTypes[item.blockType].name} (${player.inventory[item.blockType]})`);
            continue;
        }
        
        // Удаление старых предметов (через 5 минут)
        item.lifetime++;
        if (item.lifetime > 18000) {
            scene.remove(item.mesh);
            droppedItems.splice(i, 1);
        }
    }
}

function playPickupSound() {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    oscillator.frequency.setValueAtTime(800, audioCtx.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(1200, audioCtx.currentTime + 0.1);
    
    gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
    
    oscillator.start(audioCtx.currentTime);
    oscillator.stop(audioCtx.currentTime + 0.1);
}

function createInventory() {
    const inventoryGrid = document.getElementById('inventory-grid');
    inventoryGrid.innerHTML = '';
    
    blockTypes.forEach((block, index) => {
        const slot = document.createElement('div');
        slot.className = 'inventory-slot';
        if (index === selectedBlock) {
            slot.classList.add('selected');
        }
        
        const preview = document.createElement('div');
        preview.className = 'block-preview';
        preview.style.background = `#${block.color.toString(16).padStart(6, '0')}`;
        
        // Если это факел, добавляем свечение
        if (block.light) {
            preview.style.boxShadow = `0 0 15px #${block.color.toString(16).padStart(6, '0')}`;
        }
        
        const name = document.createElement('div');
        name.className = 'block-name';
        name.textContent = block.name;
        
        // Показываем количество в режиме выживания
        if (gameMode === 'survival') {
            const count = player.inventory[index] || 0;
            const countDiv = document.createElement('div');
            countDiv.style.fontSize = '10px';
            countDiv.style.color = count > 0 ? '#0f0' : '#f00';
            countDiv.textContent = `x${count}`;
            slot.appendChild(countDiv);
        }
        
        slot.appendChild(preview);
        slot.appendChild(name);
        
        slot.addEventListener('click', () => {
            // В режиме выживания можно выбрать только блоки, которые есть
            if (gameMode === 'survival' && (!player.inventory[index] || player.inventory[index] <= 0)) {
                console.log('У вас нет этого блока!');
                return;
            }
            
            selectedBlock = index;
            document.querySelectorAll('.inventory-slot').forEach((s, i) => {
                s.classList.toggle('selected', i === selectedBlock);
            });
            document.querySelectorAll('.tool-slot').forEach((s, i) => {
                s.classList.toggle('active', i === selectedBlock);
            });
        });
        
        inventoryGrid.appendChild(slot);
    });
}

function toggleInventory() {
    inventoryOpen = !inventoryOpen;
    const inventory = document.getElementById('inventory');
    inventory.classList.toggle('hidden', !inventoryOpen);
    
    // Обновляем инвентарь при открытии
    if (inventoryOpen) {
        createInventory();
        document.exitPointerLock();
    } else if (canvas && gameStarted) {
        canvas.requestPointerLock();
    }
}

// Функции чата
function addChatMessage(message, type = 'player') {
    const chatMessagesDiv = document.getElementById('chat-messages');
    const messageDiv = document.createElement('div');
    messageDiv.className = `chat-message ${type}`;
    
    if (type === 'player') {
        messageDiv.textContent = `Игрок: ${message}`;
    } else {
        messageDiv.textContent = message;
    }
    
    chatMessagesDiv.appendChild(messageDiv);
    chatMessages.push({ message, type, time: Date.now() });
    
    // Показываем чат
    chatMessagesDiv.classList.add('visible');
    
    // Прокручиваем вниз
    chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
    
    // Автоматически скрываем через 5 секунд
    clearTimeout(chatMessageTimeout);
    chatMessageTimeout = setTimeout(() => {
        if (!chatOpen) {
            chatMessagesDiv.classList.remove('visible');
        }
    }, 5000);
    
    // Ограничиваем количество сообщений
    if (chatMessages.length > 50) {
        chatMessages.shift();
        chatMessagesDiv.removeChild(chatMessagesDiv.firstChild);
    }
}

function openChat() {
    chatOpen = true;
    const chatInput = document.getElementById('chat-input');
    const chatInputContainer = document.getElementById('chat-input-container');
    const chatMessagesDiv = document.getElementById('chat-messages');
    
    chatInputContainer.classList.add('visible');
    chatMessagesDiv.classList.add('visible');
    chatInput.value = '';
    chatInput.focus();
    
    // Отключаем pointer lock
    document.exitPointerLock();
}

function closeChat() {
    chatOpen = false;
    const chatInputContainer = document.getElementById('chat-input-container');
    
    chatInputContainer.classList.remove('visible');
    
    // Включаем pointer lock обратно
    if (canvas && gameStarted) {
        canvas.requestPointerLock();
    }
    
    // Скрываем сообщения через 5 секунд
    clearTimeout(chatMessageTimeout);
    chatMessageTimeout = setTimeout(() => {
        document.getElementById('chat-messages').classList.remove('visible');
    }, 5000);
}

function sendChatMessage() {
    const chatInput = document.getElementById('chat-input');
    const message = chatInput.value.trim();
    
    if (message) {
        // Обработка команд
        if (message.startsWith('/')) {
            handleChatCommand(message);
        } else {
            addChatMessage(message, 'player');
            
            // Отправляем в мультиплеер
            if (isMultiplayer) {
                broadcastToAll({
                    type: 'chat',
                    message: message,
                    nickname: playerNickname
                });
            }
        }
    }
    
    closeChat();
}

function handleChatCommand(command) {
    const parts = command.toLowerCase().split(' ');
    const cmd = parts[0];
    
    switch(cmd) {
        case '/help':
            addChatMessage('Команды: /help, /time, /heal, /fly, /tp x y z, /clear', 'system');
            break;
        case '/time':
            const now = new Date();
            addChatMessage(`Время: ${now.toLocaleTimeString()}`, 'system');
            break;
        case '/heal':
            if (gameMode === 'survival') {
                player.health = player.maxHealth;
                player.hunger = player.maxHunger;
                document.getElementById('health').textContent = player.health;
                document.getElementById('hunger').textContent = player.hunger;
                addChatMessage('Здоровье и голод восстановлены!', 'system');
            } else {
                addChatMessage('Команда доступна только в режиме выживания', 'system');
            }
            break;
        case '/fly':
            if (gameMode === 'creative') {
                player.flying = !player.flying;
                addChatMessage(`Полёт ${player.flying ? 'включен' : 'выключен'}`, 'system');
            } else {
                addChatMessage('Полёт доступен только в творческом режиме', 'system');
            }
            break;
        case '/tp':
            if (parts.length === 4) {
                const x = parseFloat(parts[1]);
                const y = parseFloat(parts[2]);
                const z = parseFloat(parts[3]);
                if (!isNaN(x) && !isNaN(y) && !isNaN(z)) {
                    player.x = x;
                    player.y = y;
                    player.z = z;
                    player.velocityY = 0;
                    addChatMessage(`Телепорт на ${x}, ${y}, ${z}`, 'system');
                } else {
                    addChatMessage('Неверные координаты. Используйте: /tp x y z', 'system');
                }
            } else {
                addChatMessage('Используйте: /tp x y z', 'system');
            }
            break;
        case '/clear':
            document.getElementById('chat-messages').innerHTML = '';
            chatMessages = [];
            addChatMessage('Чат очищен', 'system');
            break;
        default:
            addChatMessage('Неизвестная команда. Используйте /help', 'system');
    }
}

document.getElementById('continue-btn').addEventListener('click', () => {
    const nickname = document.getElementById('player-nickname-input').value.trim();
    
    if (!nickname) {
        alert('Введите никнейм!');
        return;
    }
    
    if (nickname.length < 2) {
        alert('Никнейм должен быть минимум 2 символа');
        return;
    }
    
    playerNickname = nickname;
    
    // Показываем никнейм в правом нижнем углу
    document.getElementById('player-nickname-display').textContent = playerNickname;
    document.getElementById('player-info').classList.add('visible');
    
    // Скрываем ввод никнейма и показываем выбор режима
    document.getElementById('nickname-entry').style.display = 'none';
    document.getElementById('mode-selection').style.display = 'block';
    
    addChatMessage(`Добро пожаловать, ${playerNickname}!`, 'system');
});

// Обработка Enter в поле никнейма
document.getElementById('player-nickname-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        document.getElementById('continue-btn').click();
    }
});

document.getElementById('creative-mode').addEventListener('click', () => {
    gameMode = 'creative';
    document.getElementById('mode-specific-info').textContent = 'Двойной прыжок - полёт | I - вкл/выкл полёт | Shift - вниз (в полёте)';
    document.getElementById('game-info').style.display = 'block';
    document.getElementById('creative-mode').style.opacity = '1';
    document.getElementById('survival-mode').style.opacity = '0.5';
});

document.getElementById('survival-mode').addEventListener('click', () => {
    gameMode = 'survival';
    document.getElementById('mode-specific-info').textContent = 'Следите за здоровьем и голодом! Падение с высоты наносит урон.';
    document.getElementById('game-info').style.display = 'block';
    document.getElementById('creative-mode').style.opacity = '0.5';
    document.getElementById('survival-mode').style.opacity = '1';
});

document.getElementById('start-game').addEventListener('click', () => {
    if (!gameMode) {
        addChatMessage('Сначала выберите режим игры!', 'system');
        return;
    }
    
    isMultiplayer = false;
    document.getElementById('instructions').classList.add('hidden');
    
    setTimeout(() => {
        startGame();
    }, 100);
});

document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    
    // Переключение камеры на F5
    if (e.key === 'F5') {
        e.preventDefault();
        toggleCamera();
        return;
    }
    
    // Открытие чата на T или Enter
    if ((e.code === 'KeyT' || e.code === 'Enter') && !chatOpen && !inventoryOpen && gameStarted) {
        e.preventDefault();
        openChat();
        return;
    }
    
    // Если чат открыт, не обрабатываем игровые клавиши
    if (chatOpen) {
        if (e.code === 'Enter') {
            e.preventDefault();
            sendChatMessage();
        } else if (e.code === 'Escape') {
            e.preventDefault();
            closeChat();
        }
        return;
    }
    
    // Открытие/закрытие инвентаря на Tab
    if (e.code === 'Tab') {
        e.preventDefault();
        toggleInventory();
        return;
    }
    
    // Переключение режима полёта на I (только в творческом режиме)
    if ((key === 'i' || key === 'ш') && gameMode === 'creative') {
        player.flying = !player.flying;
        if (!player.flying) {
            player.velocityY = 0;
        }
        addChatMessage(`Режим полёта ${player.flying ? 'включен' : 'выключен'}`, 'system');
        return;
    }
    
    // Если инвентарь открыт, не обрабатываем игровые клавиши
    if (inventoryOpen) return;
    
    // Обработка прыжка и двойного прыжка для полёта
    if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        
        const currentTime = Date.now();
        const timeSinceLastJump = currentTime - lastJumpTime;
        
        // Двойной прыжок для включения полёта (только в творческом режиме)
        if (gameMode === 'creative' && timeSinceLastJump < DOUBLE_JUMP_TIME && !player.flying) {
            player.flying = true;
            player.velocityY = 0;
            addChatMessage('Режим полёта включен', 'system');
            lastJumpTime = 0;
            return;
        }
        
        // Обычный прыжок
        if (!player.flying && player.onGround && player.canJump && player.velocityY === 0) {
            player.velocityY = JUMP_FORCE;
            player.onGround = false;
            player.canJump = false;
            lastJumpTime = currentTime;
        }
        
        // Полёт вверх (только в творческом режиме)
        if (player.flying && gameMode === 'creative') {
            keys['space_fly'] = true;
        }
        
        return;
    }
    
    keys[key] = true;
    
    const num = parseInt(e.key);
    if (num >= 1 && num <= blockTypes.length) {
        selectedBlock = num - 1;
        document.querySelectorAll('.tool-slot').forEach((slot, i) => {
            slot.classList.toggle('active', i === selectedBlock);
        });
        document.querySelectorAll('.inventory-slot').forEach((slot, i) => {
            slot.classList.toggle('selected', i === selectedBlock);
        });
    }
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    keys[key] = false;
    
    // Разрешаем прыжок снова только после отпускания пробела
    if (e.code === 'Space') {
        player.canJump = true;
        keys['space_fly'] = false;
    }
});

document.addEventListener('mousemove', (e) => {
    if (!gameStarted || document.pointerLockElement === null || chatOpen) return;
    
    const mouseX = e.movementX || e.mozMovementX || 0;
    const mouseY = e.movementY || e.mozMovementY || 0;
    
    // Уменьшенная чувствительность мыши
    const sensitivity = 0.001;
    
    // Обновляем углы поворота
    yaw -= mouseX * sensitivity;
    pitch -= mouseY * sensitivity;
    
    // Ограничиваем pitch чтобы не переворачиваться
    pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, pitch));
});

document.addEventListener('mousedown', (e) => {
    if (!gameStarted || document.pointerLockElement === null || inventoryOpen || chatOpen) return;
    
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(world);
    
    if (e.button === 0) { // ЛКМ - удалить блок или убить животное
        // Проверяем животных
        const animalIntersects = raycaster.intersectObjects(animals.filter(a => a.alive).map(a => a.mesh), true);
        if (animalIntersects.length > 0) {
            const hitAnimal = animals.find(a => a.mesh === animalIntersects[0].object.parent);
            if (hitAnimal && hitAnimal.alive) {
                hitAnimal.health -= 20;
                if (hitAnimal.health <= 0) {
                    hitAnimal.alive = false;
                    scene.remove(hitAnimal.mesh);
                    
                    // Дроп еды
                    if (gameMode === 'survival') {
                        player.hunger = Math.min(player.maxHunger, player.hunger + 30);
                        document.getElementById('hunger').textContent = player.hunger;
                        console.log('Получено мясо! +30 голода');
                    }
                }
            }
            return;
        }
        
        // Проверяем блоки
        if (intersects.length > 0) {
            const currentTime = Date.now();
            if (currentTime - lastBreakTime < BREAK_COOLDOWN) {
                return; // Кулдаун не прошёл
            }
            
            const block = intersects[0].object;
            
            // Удаляем блок (предмет выпадет автоматически)
            removeBlock(block);
            lastBreakTime = currentTime;
        }
    } else if (e.button === 2) { // ПКМ - поставить блок
        if (intersects.length > 0) {
            const intersect = intersects[0];
            
            // В режиме выживания проверяем наличие блока в инвентаре
            if (gameMode === 'survival') {
                if (!player.inventory[selectedBlock] || player.inventory[selectedBlock] <= 0) {
                    console.log('У вас нет этого блока!');
                    return;
                }
            }
            
            const normal = intersect.face.normal;
            const newPos = {
                x: Math.round(intersect.object.position.x + normal.x),
                y: Math.round(intersect.object.position.y + normal.y),
                z: Math.round(intersect.object.position.z + normal.z)
            };
            
            const playerBox = {
                minX: player.x - 0.4,
                maxX: player.x + 0.4,
                minY: player.y,
                maxY: player.y + player.height,
                minZ: player.z - 0.4,
                maxZ: player.z + 0.4
            };
            
            const blockBox = {
                minX: newPos.x - 0.5,
                maxX: newPos.x + 0.5,
                minY: newPos.y - 0.5,
                maxY: newPos.y + 0.5,
                minZ: newPos.z - 0.5,
                maxZ: newPos.z + 0.5
            };
            
            const collision = !(
                playerBox.maxX < blockBox.minX ||
                playerBox.minX > blockBox.maxX ||
                playerBox.maxY < blockBox.minY ||
                playerBox.minY > blockBox.maxY ||
                playerBox.maxZ < blockBox.minZ ||
                playerBox.minZ > blockBox.maxZ
            );
            
            if (!collision) {
                createBlock(newPos.x, newPos.y, newPos.z, selectedBlock);
                
                // Отправляем в мультиплеер
                if (isMultiplayer) {
                    broadcastToAll({
                        type: 'blockPlace',
                        x: newPos.x,
                        y: newPos.y,
                        z: newPos.z,
                        blockType: selectedBlock
                    });
                }
                
                // В режиме выживания уменьшаем количество блоков
                if (gameMode === 'survival') {
                    player.inventory[selectedBlock]--;
                }
            }
        }
    }
});

document.addEventListener('contextmenu', (e) => e.preventDefault());

document.querySelectorAll('.tool-slot').forEach((slot, index) => {
    slot.addEventListener('click', () => {
        selectedBlock = index;
        document.querySelectorAll('.tool-slot').forEach((s, i) => {
            s.classList.toggle('active', i === selectedBlock);
        });
    });
});

function checkCollision(x, y, z) {
    const playerBox = {
        minX: x - 0.3,
        maxX: x + 0.3,
        minY: y,
        maxY: y + player.height,
        minZ: z - 0.3,
        maxZ: z + 0.3
    };
    
    // Оптимизация: проверяем только близкие блоки
    for (let block of world) {
        const bx = block.position.x;
        const by = block.position.y;
        const bz = block.position.z;
        
        // Быстрая проверка расстояния
        if (Math.abs(bx - x) > 2 || Math.abs(by - y) > 3 || Math.abs(bz - z) > 2) {
            continue;
        }
        
        const blockBox = {
            minX: bx - 0.5,
            maxX: bx + 0.5,
            minY: by - 0.5,
            maxY: by + 0.5,
            minZ: bz - 0.5,
            maxZ: bz + 0.5
        };
        
        if (!(
            playerBox.maxX <= blockBox.minX ||
            playerBox.minX >= blockBox.maxX ||
            playerBox.maxY <= blockBox.minY ||
            playerBox.minY >= blockBox.maxY ||
            playerBox.maxZ <= blockBox.minZ ||
            playerBox.minZ >= blockBox.maxZ
        )) {
            return true;
        }
    }
    return false;
}

function update() {
    if (!gameStarted || inventoryOpen || chatOpen) return;

    // Обновление режима выживания
    if (gameMode === 'survival') {
        updateSurvival();
    }
    
    // Обновление животных
    updateAnimals();
    
    // Обновление выпавших предметов
    updateDroppedItems();

    // Вычисляем направления движения
    let moveX = 0, moveZ = 0, moveY = 0;
    
    // Проверяем бег (Shift)
    const isRunning = keys['shift'] && !player.flying;
    const speedMultiplier = isRunning ? 1.8 : 1.0;
    const currentSpeed = player.flying ? player.flySpeed : player.speed * speedMultiplier;

    // W/S - движение вперёд/назад относительно направления взгляда
    if (keys['w'] || keys['ц']) {
        moveX -= Math.sin(yaw);
        moveZ -= Math.cos(yaw);
    }
    if (keys['s'] || keys['ы']) {
        moveX += Math.sin(yaw);
        moveZ += Math.cos(yaw);
    }
    
    // A/D - движение влево/вправо относительно направления взгляда
    if (keys['a'] || keys['ф']) {
        moveX -= Math.cos(yaw);
        moveZ += Math.sin(yaw);
    }
    if (keys['d'] || keys['в']) {
        moveX += Math.cos(yaw);
        moveZ -= Math.sin(yaw);
    }

    // Режим полёта - управление высотой (только в творческом режиме)
    if (player.flying && gameMode === 'creative') {
        if (keys['space_fly']) {
            moveY += 1;
        }
        if (keys['shift']) {
            moveY -= 1;
        }
    }

    // Нормализуем вектор движения для одинаковой скорости
    if (player.flying && gameMode === 'creative') {
        // В режиме полёта нормализуем 3D вектор
        const moveLength = Math.sqrt(moveX * moveX + moveY * moveY + moveZ * moveZ);
        if (moveLength > 0) {
            moveX = (moveX / moveLength) * currentSpeed;
            moveY = (moveY / moveLength) * currentSpeed;
            moveZ = (moveZ / moveLength) * currentSpeed;
        }
    } else {
        // На земле нормализуем только 2D вектор
        const moveLength = Math.sqrt(moveX * moveX + moveZ * moveZ);
        if (moveLength > 0) {
            moveX = (moveX / moveLength) * currentSpeed;
            moveZ = (moveZ / moveLength) * currentSpeed;
        }
    }

    // Применяем гравитацию только если не летаем и не на земле
    if (!player.flying && !player.onGround) {
        player.velocityY += GRAVITY;
    }
    
    // Ограничиваем скорость падения
    if (player.velocityY < -0.6) {
        player.velocityY = -0.6;
    }
    
    // Движение по X
    let newX = player.x + moveX;
    if (!checkCollision(newX, player.y, player.z)) {
        player.x = newX;
    }
    
    // Движение по Z
    let newZ = player.z + moveZ;
    if (!checkCollision(player.x, player.y, newZ)) {
        player.z = newZ;
    }
    
    // Движение по Y
    if (player.flying && gameMode === 'creative') {
        // В режиме полёта свободное движение по Y
        let newY = player.y + moveY;
        if (!checkCollision(player.x, newY, player.z)) {
            player.y = newY;
        }
        player.onGround = false;
        player.velocityY = 0;
    } else {
        // Обычная физика
        const groundCheck = checkCollision(player.x, player.y - 0.1, player.z);
        
        if (groundCheck && Math.abs(player.velocityY) < 0.01) {
            player.onGround = true;
            player.velocityY = 0;
            const targetY = Math.round(player.y);
            if (Math.abs(player.y - targetY) < 0.05) {
                player.y = targetY;
            }
        } else {
            let newY = player.y + player.velocityY;
            let oldY = player.y;
            
            if (player.velocityY < 0) {
                if (checkCollision(player.x, newY, player.z)) {
                    player.y = Math.ceil(newY);
                    
                    // Урон от падения в режиме выживания
                    if (gameMode === 'survival' && player.velocityY < -0.35) {
                        const fallDamage = Math.floor(Math.abs(player.velocityY) * 40);
                        takeDamage(fallDamage);
                    }
                    
                    player.velocityY = 0;
                    player.onGround = true;
                } else {
                    player.y = newY;
                    player.onGround = false;
                }
            } else if (player.velocityY > 0) {
                if (checkCollision(player.x, newY, player.z)) {
                    player.velocityY = 0;
                } else {
                    player.y = newY;
                }
                player.onGround = false;
            }
        }
    }
    
    // Телепорт если упал
    if (player.y < -20) {
        player.x = 0;
        player.y = 15;
        player.z = 0;
        player.velocityY = 0;
        
        // Урон в режиме выживания
        if (gameMode === 'survival') {
            takeDamage(50);
        }
    }

    // Обновляем позицию камеры
    updateCamera();
    
    // Отправляем позицию в мультиплеере
    if (isMultiplayer) {
        broadcastPosition();
    }
}

function updateSurvival() {
    // Уменьшение голода со временем
    hungerTimer++;
    if (hungerTimer > 300) { // Каждые 5 секунд
        player.hunger = Math.max(0, player.hunger - 1);
        document.getElementById('hunger').textContent = player.hunger;
        hungerTimer = 0;
        
        // Дополнительный голод при беге
        if (keys['shift'] && (keys['w'] || keys['s'] || keys['a'] || keys['d'])) {
            player.hunger = Math.max(0, player.hunger - 1);
        }
    }
    
    // Урон от голода
    if (player.hunger === 0) {
        healthTimer++;
        if (healthTimer > 60) { // Каждую секунду
            takeDamage(5);
            healthTimer = 0;
        }
    }
    
    // Смерть
    if (player.health <= 0) {
        alert('Вы погибли! Игра перезапускается...');
        location.reload();
    }
}

function takeDamage(amount) {
    if (gameMode !== 'survival') return;
    
    player.health = Math.max(0, player.health - amount);
    document.getElementById('health').textContent = player.health;
    
    // Визуальный эффект урона
    document.body.style.animation = 'damage-flash 0.3s';
    setTimeout(() => {
        document.body.style.animation = '';
    }, 300);
}

function animate() {
    if (!gameStarted) return;
    requestAnimationFrame(animate);
    update();
    if (isMultiplayer) {
        updateOtherPlayers();
    }
    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    if (camera && renderer) {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }
});


function removeBlock(block) {
    // Удаляем свет если он есть
    if (block.userData.light) {
        scene.remove(block.userData.light);
    }
    
    // Создаём выпавший предмет
    const blockType = block.userData.blockType;
    createDroppedItem(
        block.position.x,
        block.position.y + 0.5,
        block.position.z,
        blockType
    );
    
    // Отправляем в мультиплеер
    if (isMultiplayer) {
        broadcastToAll({
            type: 'blockBreak',
            x: block.position.x,
            y: block.position.y,
            z: block.position.z
        });
    }
    
    scene.remove(block);
    const index = world.indexOf(block);
    if (index > -1) {
        world.splice(index, 1);
    }
}


// Функция копирования ID
function copyPeerId() {
    const text = document.getElementById('peer-id-text').textContent;
    navigator.clipboard.writeText(text).then(() => {
        addChatMessage('ID скопирован в буфер обмена!', 'system');
    });
}

// Мультиплеер функции
function initMultiplayer() {
    if (peer) return;
    
    // Генерируем простой 5-значный ID
    myPeerId = Math.floor(10000 + Math.random() * 90000).toString();
    multiplayerReady = true;
    
    console.log('Мой ID:', myPeerId);
    addChatMessage('✓ ID создан!', 'system');
    
    // Показываем ID сразу
    document.getElementById('peer-id-text').textContent = myPeerId;
    document.getElementById('player-id').textContent = myPeerId;
    
    // Используем простой WebRTC без внешнего сервера
    try {
        peer = new Peer(myPeerId, {
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ]
            }
        });
        
        peer.on('open', (id) => {
            console.log('Peer открыт с ID:', id);
        });
        
        peer.on('connection', (conn) => {
            addChatMessage('Входящее подключение...', 'system');
            setupConnection(conn);
        });
        
        peer.on('error', (err) => {
            console.error('Peer ошибка:', err);
            
            // Игнорируем ошибки сервера, работаем локально
            if (err.type === 'peer-unavailable') {
                addChatMessage('Комната не найдена. Проверьте ID', 'system');
            } else if (err.type === 'network') {
                addChatMessage('Проверьте подключение к интернету', 'system');
            } else {
                console.log('Ошибка:', err.type, '- продолжаем работу');
            }
        });
        
        peer.on('disconnected', () => {
            console.log('Peer отключен');
        });
        
    } catch (e) {
        console.error('Ошибка создания Peer:', e);
        // Продолжаем работу даже при ошибке
        addChatMessage('Работа в локальном режиме', 'system');
    }
}

function setupConnection(conn) {
    connections.push(conn);
    
    conn.on('open', () => {
        addChatMessage(`Игрок подключился!`, 'system');
        
        // Отправляем текущее состояние мира
        conn.send({
            type: 'init',
            playerId: myPeerId,
            playerData: {
                x: player.x,
                y: player.y,
                z: player.z,
                yaw: yaw,
                color: Math.floor(Math.random() * 0xFFFFFF),
                nickname: playerNickname
            },
            blocks: world.map(b => ({
                x: b.position.x,
                y: b.position.y,
                z: b.position.z,
                type: b.userData.blockType
            }))
        });
    });
    
    conn.on('data', (data) => {
        handleMultiplayerData(data, conn);
    });
    
    conn.on('close', () => {
        const index = connections.indexOf(conn);
        if (index > -1) {
            connections.splice(index, 1);
        }
        
        // Удаляем игрока
        if (data && data.playerId) {
            const playerObj = otherPlayers.get(data.playerId);
            if (playerObj) {
                scene.remove(playerObj.mesh);
                otherPlayers.delete(data.playerId);
            }
        }
        
        addChatMessage('Игрок отключился', 'system');
    });
}

function handleMultiplayerData(data, conn) {
    switch(data.type) {
        case 'init':
            // Создаем другого игрока
            createOtherPlayer(data.playerId, data.playerData);
            
            // Показываем сообщение о подключении
            if (data.playerData.nickname) {
                addChatMessage(`${data.playerData.nickname} присоединился к игре`, 'system');
            }
            
            // Загружаем блоки
            if (data.blocks) {
                data.blocks.forEach(block => {
                    const exists = world.find(b => 
                        b.position.x === block.x && 
                        b.position.y === block.y && 
                        b.position.z === block.z
                    );
                    if (!exists) {
                        createBlock(block.x, block.y, block.z, block.type);
                    }
                });
            }
            
            // Отправляем свои данные обратно
            conn.send({
                type: 'playerData',
                playerId: myPeerId,
                x: player.x,
                y: player.y,
                z: player.z,
                yaw: yaw,
                color: Math.floor(Math.random() * 0xFFFFFF),
                nickname: playerNickname
            });
            break;
            
        case 'playerData':
            createOtherPlayer(data.playerId, {
                x: data.x,
                y: data.y,
                z: data.z,
                yaw: data.yaw,
                color: data.color,
                nickname: data.nickname
            });
            
            if (data.nickname) {
                addChatMessage(`${data.nickname} присоединился к игре`, 'system');
            }
            break;
            
        case 'move':
            const movedPlayer = otherPlayers.get(data.playerId);
            if (movedPlayer) {
                movedPlayer.targetX = data.x;
                movedPlayer.targetY = data.y;
                movedPlayer.targetZ = data.z;
                movedPlayer.targetYaw = data.yaw;
            }
            break;
            
        case 'blockPlace':
            const exists = world.find(b => 
                b.position.x === data.x && 
                b.position.y === data.y && 
                b.position.z === data.z
            );
            if (!exists) {
                createBlock(data.x, data.y, data.z, data.blockType);
            }
            break;
            
        case 'blockBreak':
            const blockToRemove = world.find(b => 
                b.position.x === data.x && 
                b.position.y === data.y && 
                b.position.z === data.z
            );
            if (blockToRemove) {
                if (blockToRemove.userData.light) {
                    scene.remove(blockToRemove.userData.light);
                }
                scene.remove(blockToRemove);
                const index = world.indexOf(blockToRemove);
                if (index > -1) {
                    world.splice(index, 1);
                }
            }
            break;
            
        case 'chat':
            const nickname = data.nickname || 'Игрок';
            addChatMessage(`${nickname}: ${data.message}`, 'player');
            break;
    }
}

function createOtherPlayer(playerId, playerData) {
    if (otherPlayers.has(playerId)) return;
    
    const group = new THREE.Group();
    
    // Тело
    const bodyGeo = new THREE.BoxGeometry(0.6, 1.5, 0.3);
    const bodyMat = new THREE.MeshLambertMaterial({ color: playerData.color || 0x00ff00 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.75;
    body.castShadow = true;
    group.add(body);
    
    // Голова
    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.position.y = 1.75;
    head.castShadow = true;
    group.add(head);
    
    // Руки
    const armGeo = new THREE.BoxGeometry(0.2, 0.8, 0.2);
    const leftArm = new THREE.Mesh(armGeo, bodyMat);
    leftArm.position.set(-0.4, 0.9, 0);
    leftArm.castShadow = true;
    group.add(leftArm);
    
    const rightArm = new THREE.Mesh(armGeo, bodyMat);
    rightArm.position.set(0.4, 0.9, 0);
    rightArm.castShadow = true;
    group.add(rightArm);
    
    // Ноги
    const legGeo = new THREE.BoxGeometry(0.25, 0.75, 0.25);
    const leftLeg = new THREE.Mesh(legGeo, bodyMat);
    leftLeg.position.set(-0.15, 0.375, 0);
    leftLeg.castShadow = true;
    group.add(leftLeg);
    
    const rightLeg = new THREE.Mesh(legGeo, bodyMat);
    rightLeg.position.set(0.15, 0.375, 0);
    rightLeg.castShadow = true;
    group.add(rightLeg);
    
    // Никнейм над головой
    if (playerData.nickname) {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.width = 256;
        canvas.height = 64;
        context.fillStyle = 'rgba(0, 0, 0, 0.7)';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.font = 'Bold 32px Arial';
        context.fillStyle = 'white';
        context.textAlign = 'center';
        context.fillText(playerData.nickname, 128, 42);
        
        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.y = 2.5;
        sprite.scale.set(2, 0.5, 1);
        group.add(sprite);
    }
    
    group.position.set(playerData.x, playerData.y, playerData.z);
    scene.add(group);
    
    otherPlayers.set(playerId, {
        mesh: group,
        x: playerData.x,
        y: playerData.y,
        z: playerData.z,
        targetX: playerData.x,
        targetY: playerData.y,
        targetZ: playerData.z,
        targetYaw: playerData.yaw || 0,
        nickname: playerData.nickname
    });
}

function updateOtherPlayers() {
    otherPlayers.forEach((playerObj) => {
        // Плавная интерполяция
        playerObj.x += (playerObj.targetX - playerObj.x) * 0.3;
        playerObj.y += (playerObj.targetY - playerObj.y) * 0.3;
        playerObj.z += (playerObj.targetZ - playerObj.z) * 0.3;
        
        playerObj.mesh.position.set(playerObj.x, playerObj.y, playerObj.z);
        playerObj.mesh.rotation.y = playerObj.targetYaw;
    });
}

function broadcastToAll(data) {
    connections.forEach(conn => {
        if (conn.open) {
            conn.send(data);
        }
    });
}

function broadcastPosition() {
    if (isMultiplayer && connections.length > 0) {
        broadcastToAll({
            type: 'move',
            playerId: myPeerId,
            x: player.x,
            y: player.y,
            z: player.z,
            yaw: yaw
        });
    }
}

// Создание модели игрока для вида от третьего лица
function createPlayerModel() {
    const group = new THREE.Group();
    
    // Тело
    const bodyGeo = new THREE.BoxGeometry(0.6, 1.5, 0.3);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x4a90e2 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.75;
    body.castShadow = true;
    group.add(body);
    
    // Голова
    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.position.y = 1.75;
    head.castShadow = true;
    group.add(head);
    
    // Руки
    const armGeo = new THREE.BoxGeometry(0.2, 0.8, 0.2);
    const leftArm = new THREE.Mesh(armGeo, bodyMat);
    leftArm.position.set(-0.4, 0.9, 0);
    leftArm.castShadow = true;
    group.add(leftArm);
    
    const rightArm = new THREE.Mesh(armGeo, bodyMat);
    rightArm.position.set(0.4, 0.9, 0);
    rightArm.castShadow = true;
    group.add(rightArm);
    
    // Ноги
    const legGeo = new THREE.BoxGeometry(0.25, 0.75, 0.25);
    const leftLeg = new THREE.Mesh(legGeo, bodyMat);
    leftLeg.position.set(-0.15, 0.375, 0);
    leftLeg.castShadow = true;
    group.add(leftLeg);
    
    const rightLeg = new THREE.Mesh(legGeo, bodyMat);
    rightLeg.position.set(0.15, 0.375, 0);
    rightLeg.castShadow = true;
    group.add(rightLeg);
    
    group.visible = false;
    scene.add(group);
    playerModel = group;
}

function toggleCamera() {
    if (cameraMode === 'first') {
        cameraMode = 'third';
        if (playerModel) {
            playerModel.visible = true;
        }
        document.getElementById('camera-mode').textContent = '📷 Вид: От третьего лица';
        addChatMessage('Камера: вид от третьего лица', 'system');
    } else {
        cameraMode = 'first';
        if (playerModel) {
            playerModel.visible = false;
        }
        document.getElementById('camera-mode').textContent = '📷 Вид: От первого лица';
        addChatMessage('Камера: вид от первого лица', 'system');
    }
}

function updateCamera() {
    if (cameraMode === 'first') {
        // Вид от первого лица
        const cameraHeight = 1.6;
        camera.position.set(player.x, player.y + cameraHeight, player.z);
        camera.rotation.order = 'YXZ';
        camera.rotation.y = yaw;
        camera.rotation.x = pitch;
    } else {
        // Вид от третьего лица
        const distance = 5;
        const height = 2;
        
        const offsetX = Math.sin(yaw) * distance;
        const offsetZ = Math.cos(yaw) * distance;
        
        camera.position.set(
            player.x + offsetX,
            player.y + height,
            player.z + offsetZ
        );
        
        camera.lookAt(player.x, player.y + 1, player.z);
        
        // Обновляем модель игрока
        if (playerModel) {
            playerModel.position.set(player.x, player.y, player.z);
            playerModel.rotation.y = yaw;
        }
    }
}

// Обработчики кнопок мультиплеера
document.getElementById('create-room-btn').addEventListener('click', () => {
    if (!multiplayerReady || !myPeerId) {
        addChatMessage('⏳ Подождите, подключение еще не установлено...', 'system');
        return;
    }
    
    document.getElementById('my-peer-id').style.display = 'block';
    addChatMessage(`✓ Комната создана! Поделитесь ID с другом`, 'system');
    
    // Запускаем игру
    setTimeout(() => {
        document.getElementById('multiplayer-panel').style.display = 'none';
        startGame();
    }, 500);
});

document.getElementById('join-room-btn').addEventListener('click', () => {
    const peerId = document.getElementById('peer-id-input').value.trim();
    
    if (!peerId) {
        addChatMessage('❌ Введите ID комнаты!', 'system');
        return;
    }
    
    if (!multiplayerReady || !peer) {
        addChatMessage('⏳ Подождите, подключение еще не установлено...', 'system');
        return;
    }
    
    addChatMessage(`Подключение к ${peerId}...`, 'system');
    
    try {
        const conn = peer.connect(peerId);
        
        conn.on('open', () => {
            addChatMessage('✓ Подключено к комнате!', 'system');
        });
        
        setupConnection(conn);
        
        // Запускаем игру
        setTimeout(() => {
            document.getElementById('multiplayer-panel').style.display = 'none';
            startGame();
        }, 500);
    } catch (e) {
        addChatMessage('❌ Ошибка подключения: ' + e.message, 'system');
    }
});

document.getElementById('close-mp-panel').addEventListener('click', () => {
    document.getElementById('multiplayer-panel').style.display = 'none';
    document.getElementById('instructions').classList.remove('hidden');
    document.getElementById('player-info').classList.remove('visible');
    
    // Сброс
    document.getElementById('nickname-section').style.display = 'block';
    document.getElementById('room-section').style.display = 'none';
    document.getElementById('nickname-input').value = '';
    playerNickname = '';
});

function startGame() {
    initThree();
    
    // Настройки для творческого режима
    if (gameMode === 'creative') {
        player.flying = true;
        document.getElementById('mode-display').textContent = '🎨 Творческий режим';
    } else {
        // Настройки для режима выживания
        document.getElementById('mode-display').textContent = '⚔️ Режим выживания';
        document.getElementById('survival-stats').style.display = 'block';
    }
    
    setTimeout(() => {
        gameStarted = true;
        canvas = document.querySelector('canvas');
        if (canvas) {
            canvas.requestPointerLock = canvas.requestPointerLock || canvas.mozRequestPointerLock;
            canvas.addEventListener('click', () => {
                if (document.pointerLockElement === null && !chatOpen) {
                    canvas.requestPointerLock();
                }
            });
            canvas.requestPointerLock();
        }
        animate();
        
        // Приветственное сообщение в чате
        addChatMessage(`Добро пожаловать в игру, ${playerNickname}!`, 'system');
        addChatMessage('Нажмите T или Enter для открытия чата', 'system');
        addChatMessage('Нажмите F5 для смены камеры', 'system');
        if (isMultiplayer) {
            addChatMessage('Режим мультиплеера активен!', 'system');
        }
    }, 100);
    
    console.log(`Игра запущена в режиме: ${gameMode}`);
}
